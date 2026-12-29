import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  getComputedTimeline,
  upsertCalendarEntry,
} from "@/lib/calendar-repo";
import {
  addDays,
  CalendarStatus,
  CALENDAR_STATUSES,
  diffDays,
  formatIsoDate,
  summarizeDays,
} from "@/lib/calendar";
import { parseJsonSafe, getUserAccessContext } from "@/lib/org";
import {
  buildJiraUrl,
  extractTicketKey,
  parseDurationToMinutes,
} from "@/lib/worklogs";
import { logActivity } from "@/lib/activity";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const todayIso = formatIsoDate(new Date());
  const yesterdayIso = addDays(todayIso, -1);
  const access = await getUserAccessContext(user.userId, user.email);

  const [bundlesRaw, timeline, dailyAll, worklogsAll] = await Promise.all([
    db
      .prepare(
        "SELECT id, name, items_json, created_at FROM task_bundles WHERE user_id = ? ORDER BY id DESC"
      )
      .all<{
        id: number;
        name: string;
        items_json: string;
        created_at: string;
      }>(user.userId),
    getComputedTimeline(user.userId, {
      month: todayIso.slice(0, 7),
      mode: "cycle",
      startMonth: `${todayIso.slice(0, 4)}-01`,
    }),
    db
      .prepare(
        "SELECT id, date, task, status, ticket, minutes FROM daily_worklog_entries WHERE user_id = ? ORDER BY date DESC"
      )
      .all<{
        id: number;
        date: string;
        task: string;
        status: string;
        ticket: string;
        minutes: number;
      }>(user.userId),
    db
      .prepare(
        "SELECT date, type, minutes, link FROM worklog_entries WHERE user_id = ? ORDER BY date DESC"
      )
      .all<{
        date: string;
        type: string;
        minutes: number;
        link: string;
      }>(user.userId),
  ]);

  const taskBundles = bundlesRaw.map((b) => ({
    id: b.id,
    name: b.name,
    items: parseJsonSafe<
      Array<{ task: string; ticket?: string; minutes: number }>
    >(b.items_json, []),
  }));

  // Expiring CO+ credits
  const validityDays = timeline.settings.compOffValidityDays || 90;
  const expiringCompOffs = timeline.days
    .filter((d) => d.status === "CO+" && d.date <= todayIso)
    .map((d) => {
      const expiresOn = addDays(d.date, validityDays);
      const daysLeft = diffDays(todayIso, expiresOn);
      return { earnedOn: d.date, expiresOn, daysLeft };
    })
    .filter((c) => c.daysLeft >= 0 && c.daysLeft <= 30)
    .sort((a, b) => a.daysLeft - b.daysLeft);

  // Yesterday forgot-to-check-out
  const yDay = timeline.days.find((d) => d.date === yesterdayIso);
  const missingCheckoutYesterday = Boolean(
    yDay && yDay.checkIn && !yDay.checkOut
  )
    ? {
        date: yesterdayIso,
        checkIn: yDay!.checkIn,
        suggestedCheckOut: (() => {
          const [hh, mm] = yDay!.checkIn.split(":").map(Number);
          if (!Number.isFinite(hh) || !Number.isFinite(mm)) return "18:00";
          const endMin = hh * 60 + mm + Math.round((timeline.settings.officeHoursLimit || 9) * 60);
          return `${String(Math.min(23, Math.floor(endMin / 60))).padStart(
            2,
            "0"
          )}:${String(endMin % 60).padStart(2, "0")}`;
        })(),
      }
    : null;

  // Blocker radar: tasks postponed or duplicated >= 3 times
  const taskCounts = new Map<string, { task: string; count: number; lastDate: string }>();
  for (const d of dailyAll) {
    if (d.status === "Postponed" || d.status === "Todo") {
      const key = d.task.trim().toLowerCase();
      const prev = taskCounts.get(key);
      taskCounts.set(key, {
        task: d.task,
        count: (prev?.count ?? 0) + 1,
        lastDate: prev?.lastDate && prev.lastDate > d.date ? prev.lastDate : d.date,
      });
    }
  }
  const blockerRadar = Array.from(taskCounts.values())
    .filter((x) => x.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  // Consistency streak (consecutive days with worklog entries)
  const loggedDates = new Set(worklogsAll.map((w) => w.date));
  let streak = 0;
  let cursor = todayIso;
  for (let i = 0; i < 60; i++) {
    if (loggedDates.has(cursor)) {
      streak++;
      cursor = addDays(cursor, -1);
    } else if (i === 0) {
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
  }

  // Year in Review
  const currentYear = todayIso.slice(0, 4);
  const yearDays = timeline.days.filter(
    (d) => d.date.startsWith(currentYear) && d.date <= todayIso
  );
  const yearSummary = summarizeDays(currentYear, yearDays);
  const yearWorklogMinutes = worklogsAll
    .filter((w) => w.date.startsWith(currentYear))
    .reduce((sum, w) => sum + w.minutes, 0);

  // Allowance calculator (active cycle)
  const activeDays = timeline.days.filter(
    (d) =>
      d.date >= timeline.activeRange.startDate &&
      d.date <= timeline.activeRange.endDate
  );
  const activeSummary = summarizeDays("Current Cycle", activeDays);
  let allowanceSummary: {
    wfoDays: number;
    wfhDays: number;
    wfoRate: number;
    wfhStipend: number;
    totalAllowance: number;
    currency: string;
  } | null = null;
  if (access.orgId) {
    const rule = await db
      .prepare("SELECT * FROM allowance_rules WHERE org_id = ?")
      .get<{
        wfo_daily_rate: number;
        wfh_monthly_stipend: number;
        currency: string;
      }>(access.orgId);
    if (rule) {
      const total =
        activeSummary.WFO * rule.wfo_daily_rate +
        (activeSummary.WFH > 0 ? rule.wfh_monthly_stipend : 0);
      allowanceSummary = {
        wfoDays: activeSummary.WFO,
        wfhDays: activeSummary.WFH,
        wfoRate: rule.wfo_daily_rate,
        wfhStipend: rule.wfh_monthly_stipend,
        totalAllowance: total,
        currency: rule.currency || "INR",
      };
    }
  }

  return NextResponse.json({
    taskBundles,
    expiringCompOffs,
    missingCheckoutYesterday,
    blockerRadar,
    consistencyStreak: streak,
    yearInReview: {
      year: currentYear,
      wfo: yearSummary.WFO,
      wfh: yearSummary.WFH,
      leaves: yearSummary.Leave,
      coPlus: yearSummary["CO+"],
      totalHoursLogged: Number((yearWorklogMinutes / 60).toFixed(1)),
    },
    allowanceSummary,
  });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const now = new Date().toISOString();

  try {
    const body = await request.json();

    if (body.mode === "fix_yesterday_checkout") {
      const date = typeof body.date === "string" ? body.date : "";
      const checkOut = typeof body.checkOut === "string" ? body.checkOut : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !checkOut) {
        return NextResponse.json(
          { error: "date and checkOut are required" },
          { status: 400 }
        );
      }
      const existing = await db
        .prepare(
          "SELECT status, note, check_in FROM calendar_entries WHERE user_id = ? AND date = ?"
        )
        .get<{ status: CalendarStatus; note: string; check_in: string }>(
          user.userId,
          date
        );
      await upsertCalendarEntry({
        userId: user.userId,
        date,
        status: existing?.status || "WFO",
        note: existing?.note || "",
        checkIn: existing?.check_in || undefined,
        checkOut,
      });
      await logActivity(
        user.userId,
        "attendance",
        `Recovered missing check-out for ${date} (${checkOut})`
      );
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "save_bundle") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const items = Array.isArray(body.items) ? body.items : [];
      if (!name || items.length === 0) {
        return NextResponse.json(
          { error: "Bundle name and at least one item are required" },
          { status: 400 }
        );
      }
      const res = await db
        .prepare(
          "INSERT INTO task_bundles (user_id, name, items_json, created_at) VALUES (?, ?, ?, ?)"
        )
        .run(user.userId, name, JSON.stringify(items), now);
      return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
    }

    if (body.mode === "delete_bundle") {
      await db
        .prepare("DELETE FROM task_bundles WHERE user_id = ? AND id = ?")
        .run(user.userId, Number(body.id));
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "apply_bundle") {
      const id = Number(body.id);
      const date =
        typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : now.slice(0, 10);
      const row = await db
        .prepare(
          "SELECT items_json FROM task_bundles WHERE user_id = ? AND id = ?"
        )
        .get<{ items_json: string }>(user.userId, id);
      if (!row) {
        return NextResponse.json({ error: "Bundle not found" }, { status: 404 });
      }
      const items = parseJsonSafe<
        Array<{ task: string; ticket?: string; minutes?: number }>
      >(row.items_json, []);
      for (const it of items) {
        await db
          .prepare(
            `INSERT INTO daily_worklog_entries
               (user_id, date, task, status, ticket, comment, minutes, created_at, updated_at)
             VALUES (?, ?, ?, 'Todo', ?, '', ?, ?, ?)`
          )
          .run(
            user.userId,
            date,
            it.task,
            it.ticket || "",
            Number(it.minutes) || 0,
            now,
            now
          );
      }
      return NextResponse.json({ ok: true, added: items.length });
    }

    if (body.mode === "split_hours") {
      const date =
        typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : now.slice(0, 10);
      const totalMinutes = Number(body.totalMinutes) || 0;
      const items = Array.isArray(body.items) ? body.items : [];
      if (totalMinutes <= 0 || items.length === 0) {
        return NextResponse.json(
          { error: "Provide totalMinutes > 0 and at least one task/ticket" },
          { status: 400 }
        );
      }
      const perItem = Math.floor(totalMinutes / items.length);
      let remainder = totalMinutes - perItem * items.length;
      for (const it of items as Array<{ task: string; ticket?: string }>) {
        const mins = perItem + (remainder > 0 ? 1 : 0);
        if (remainder > 0) remainder--;
        await db
          .prepare(
            `INSERT INTO daily_worklog_entries
               (user_id, date, task, status, ticket, comment, minutes, created_at, updated_at)
             VALUES (?, ?, ?, 'Done', ?, 'Split hours', ?, ?, ?)`
          )
          .run(
            user.userId,
            date,
            it.task || it.ticket || "Work",
            extractTicketKey(it.ticket || ""),
            mins,
            now,
            now
          );
      }
      return NextResponse.json({ ok: true, added: items.length });
    }

    if (body.mode === "nl_command") {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      const todayIso = now.slice(0, 10);
      const targetDate = /\byesterday\b/i.test(text)
        ? addDays(todayIso, -1)
        : /\btomorrow\b/i.test(text)
        ? addDays(todayIso, 1)
        : text.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1] || todayIso;

      // e.g. "mark 2026-12-26 Leave" or "mark tomorrow WFH"
      if (/^mark\s+/i.test(text)) {
        const matchedStatus = CALENDAR_STATUSES.find((st) =>
          new RegExp(`\\b${st.replace("+", "\\+")}\\b`, "i").test(text)
        );
        if (!matchedStatus) {
          return NextResponse.json(
            { error: "Could not detect attendance status (e.g. WFO, WFH, Leave, HD)" },
            { status: 400 }
          );
        }
        await upsertCalendarEntry({
          userId: user.userId,
          date: targetDate,
          status: matchedStatus,
          note: "Quick command",
        });
        return NextResponse.json({
          ok: true,
          message: `Marked ${targetDate} as ${matchedStatus}.`,
        });
      }

      // e.g. "log 1.5h PROJ-101 code review"
      if (/^log\s+/i.test(text)) {
        const durMatch = text.match(/\b(\d+(?:\.\d+)?\s*h(?:\s*\d+\s*m)?|\d+\s*m)\b/i);
        const minutes = durMatch ? parseDurationToMinutes(durMatch[1]) : 60;
        const ticket = extractTicketKey(text);
        const cleanTask = text
          .replace(/^log\s+/i, "")
          .replace(durMatch?.[0] ?? "", "")
          .replace(ticket, "")
          .replace(/\b(yesterday|today|tomorrow|\d{4}-\d{2}-\d{2})\b/gi, "")
          .trim() || ticket || "Logged Task";

        await db
          .prepare(
            `INSERT INTO worklog_entries
               (user_id, date, type, partner, remarks, minutes, link, created_at, updated_at)
             VALUES (?, ?, ?, '', ?, ?, ?, ?, ?)`
          )
          .run(
            user.userId,
            targetDate,
            ticket ? "Ticket" : "Other",
            cleanTask,
            minutes,
            ticket ? buildJiraUrl(ticket) || ticket : "",
            now,
            now
          );
        return NextResponse.json({
          ok: true,
          message: `Logged ${minutes}m on ${targetDate}: ${cleanTask}`,
        });
      }

      return NextResponse.json(
        {
          error:
            'Try "log 1.5h PROJ-101 code review" or "mark tomorrow WFH".',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: "Unsupported mode" }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Productivity action failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
