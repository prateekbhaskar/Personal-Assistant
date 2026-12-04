import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  CALENDAR_STATUSES,
  CalendarSettings,
  CalendarStatus,
} from "@/lib/calendar";
import {
  batchUpsertEntries,
  getCalendarSettings,
  getCycleOverrides,
  getPersistedEntries,
  saveCalendarSettings,
  saveCycleOverride,
} from "@/lib/calendar-repo";
import { getDb } from "@/lib/db";
import { logActivity } from "@/lib/activity";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const [settings, entries, overridesMap, worklogs, dailyWorklogs] =
    await Promise.all([
      getCalendarSettings(user.userId),
      getPersistedEntries(user.userId),
      getCycleOverrides(user.userId),
      db
        .prepare(
          "SELECT id, date, type, partner, remarks, minutes, link, jira_worklog_id, jira_synced_at, created_at, updated_at FROM worklog_entries WHERE user_id = ? ORDER BY date ASC, id ASC"
        )
        .all(user.userId),
      db
        .prepare(
          "SELECT id, date, task, status, ticket, comment, minutes, promoted_worklog_id, created_at, updated_at FROM daily_worklog_entries WHERE user_id = ? ORDER BY date ASC, id ASC"
        )
        .all(user.userId),
    ]);

  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    settings,
    cycleOverrides: Array.from(overridesMap.values()),
    entries,
    worklogs,
    dailyWorklogs,
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="personal-assistant-backup-${new Date()
        .toISOString()
        .slice(0, 10)}.json"`,
    },
  });
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as {
      settings?: Partial<CalendarSettings>;
      cycleOverrides?: Array<{
        cycleKey: string;
        startDate: string;
        endDate: string;
      }>;
      entries?: Array<{
        date: string;
        status: string;
        note?: string;
        credit_override?: number | null;
        early_checkout?: number | boolean;
        late_checkin?: number | boolean;
        check_in?: string;
        check_out?: string;
        comp_off_source_date?: string;
      }>;
      worklogs?: Array<{
        id?: number;
        date: string;
        type?: string;
        partner?: string;
        remarks?: string;
        minutes?: number;
        link?: string;
        jira_worklog_id?: string | null;
        jira_synced_at?: string | null;
        created_at?: string;
        updated_at?: string;
      }>;
      dailyWorklogs?: Array<{
        id?: number;
        date: string;
        task: string;
        status?: string;
        ticket?: string;
        comment?: string;
        minutes?: number;
        promoted_worklog_id?: number | null;
        created_at?: string;
        updated_at?: string;
      }>;
    };

    if (body.settings && typeof body.settings === "object") {
      await saveCalendarSettings(user.userId, body.settings);
    }

    let overridesCount = 0;
    if (Array.isArray(body.cycleOverrides)) {
      for (const ov of body.cycleOverrides) {
        if (
          ov &&
          typeof ov.cycleKey === "string" &&
          /^\d{4}-\d{2}$/.test(ov.cycleKey) &&
          typeof ov.startDate === "string" &&
          typeof ov.endDate === "string"
        ) {
          await saveCycleOverride({
            userId: user.userId,
            cycleKey: ov.cycleKey,
            startDate: ov.startDate,
            endDate: ov.endDate,
            force: true,
          });
          overridesCount++;
        }
      }
    }

    let entriesCount = 0;
    if (Array.isArray(body.entries)) {
      const valid = body.entries
        .filter(
          (e) =>
            e &&
            typeof e.date === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
            CALENDAR_STATUSES.includes(e.status as CalendarStatus)
        )
        .map((e) => ({
          date: e.date,
          status: e.status as CalendarStatus,
          note: typeof e.note === "string" ? e.note : "",
          earlyCheckout: Boolean(e.early_checkout),
          lateCheckin: Boolean(e.late_checkin),
          checkIn: typeof e.check_in === "string" ? e.check_in : "",
          checkOut: typeof e.check_out === "string" ? e.check_out : "",
          compOffSourceDate:
            typeof e.comp_off_source_date === "string"
              ? e.comp_off_source_date
              : "",
          creditOverride:
            e.credit_override !== undefined && e.credit_override !== null
              ? Number(e.credit_override)
              : null,
        }));

      if (valid.length > 0) {
        await batchUpsertEntries(user.userId, valid);
        entriesCount = valid.length;
      }
    }

    const db = await getDb();
    const now = new Date().toISOString();
    const worklogIdMap = new Map<number, number>();
    let worklogsCount = 0;

    if (Array.isArray(body.worklogs) && body.worklogs.length > 0) {
      const existingWl = await db
        .prepare(
          "SELECT id, date, type, remarks, minutes, link FROM worklog_entries WHERE user_id = ?"
        )
        .all<{
          id: number;
          date: string;
          type: string;
          remarks: string;
          minutes: number;
          link: string;
        }>(user.userId);
      const wlSigMap = new Map<string, number>();
      for (const w of existingWl) {
        wlSigMap.set(
          `${w.date}|${w.type.trim().toLowerCase()}|${w.remarks
            .trim()
            .toLowerCase()}|${w.minutes}|${w.link.trim().toLowerCase()}`,
          w.id
        );
      }

      const insWl = db.prepare(
        `
        INSERT INTO worklog_entries
          (user_id, date, type, partner, remarks, minutes, link, jira_worklog_id, jira_synced_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      );

      for (const w of body.worklogs) {
        if (!w || typeof w.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(w.date)) {
          continue;
        }
        const type = (w.type || "Ticket").trim();
        const partner = (w.partner || "").trim();
        const remarks = (w.remarks || "").trim();
        const minutes = Number(w.minutes) || 0;
        const link = (w.link || "").trim();
        const sig = `${w.date}|${type.toLowerCase()}|${remarks.toLowerCase()}|${minutes}|${link.toLowerCase()}`;

        const existingId = wlSigMap.get(sig);
        if (existingId !== undefined) {
          if (typeof w.id === "number") worklogIdMap.set(w.id, existingId);
          continue;
        }
        const res = await insWl.run(
          user.userId,
          w.date,
          type,
          partner,
          remarks,
          minutes,
          link,
          w.jira_worklog_id ?? null,
          w.jira_synced_at ?? null,
          w.created_at || now,
          w.updated_at || now
        );
        const newId = Number(res.lastInsertRowid);
        wlSigMap.set(sig, newId);
        if (typeof w.id === "number") worklogIdMap.set(w.id, newId);
        worklogsCount++;
      }
    }

    let dailyWorklogsCount = 0;
    if (Array.isArray(body.dailyWorklogs) && body.dailyWorklogs.length > 0) {
      const existingDaily = await db
        .prepare(
          "SELECT date, task, ticket, comment FROM daily_worklog_entries WHERE user_id = ?"
        )
        .all<{
          date: string;
          task: string;
          ticket: string;
          comment: string;
        }>(user.userId);
      const dailySigs = new Set(
        existingDaily.map(
          (d) =>
            `${d.date}|${d.task.trim().toLowerCase()}|${d.ticket
              .trim()
              .toLowerCase()}|${d.comment.trim().toLowerCase()}`
        )
      );

      const stmts: Array<{
        sql: string;
        args: (string | number | null)[];
      }> = [];
      const insDailySql = `
        INSERT INTO daily_worklog_entries
          (user_id, date, task, status, ticket, comment, minutes, promoted_worklog_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      for (const d of body.dailyWorklogs) {
        if (
          !d ||
          typeof d.date !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(d.date) ||
          typeof d.task !== "string" ||
          !d.task.trim()
        ) {
          continue;
        }
        const task = d.task.trim();
        const ticket = (d.ticket || "").trim();
        const comment = (d.comment || "").trim();
        const sig = `${d.date}|${task.toLowerCase()}|${ticket.toLowerCase()}|${comment.toLowerCase()}`;
        if (dailySigs.has(sig)) continue;
        dailySigs.add(sig);

        const mappedPromoted =
          typeof d.promoted_worklog_id === "number"
            ? worklogIdMap.get(d.promoted_worklog_id) ?? null
            : null;

        stmts.push({
          sql: insDailySql,
          args: [
            user.userId,
            d.date,
            task,
            d.status || "Todo",
            ticket,
            comment,
            Number(d.minutes) || 0,
            mappedPromoted,
            d.created_at || now,
            d.updated_at || now,
          ],
        });
      }

      if (stmts.length > 0) {
        await db.batch(stmts);
        dailyWorklogsCount = stmts.length;
      }
    }

    await logActivity(
      user.userId,
      "backup",
      `Restored backup (${entriesCount} days, ${worklogsCount} worklogs, ${dailyWorklogsCount} daily tasks)`
    );

    return NextResponse.json({
      ok: true,
      entriesCount,
      overridesCount,
      worklogsCount,
      dailyWorklogsCount,
      settingsRestored: Boolean(body.settings),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to restore backup";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
