import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getCalendarSettings, upsertCalendarEntry } from "@/lib/calendar-repo";
import { getDb } from "@/lib/db";
import { listGoogleCalendarEvents } from "@/lib/google-calendar";
import { extractTicketKey, normalizeCsvDate, parseCsvLine } from "@/lib/worklogs";
import { logActivity } from "@/lib/activity";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const mode = request.nextUrl.searchParams.get("mode") || "gcal_suggestions";
  const date =
    request.nextUrl.searchParams.get("date") ||
    new Date().toISOString().slice(0, 10);

  if (mode === "github_suggestions") {
    const repo = request.nextUrl.searchParams.get("repo")?.trim() || "";
    const token =
      request.nextUrl.searchParams.get("token")?.trim() ||
      process.env.GITHUB_TOKEN ||
      "";
    if (!repo || !repo.includes("/")) {
      return NextResponse.json(
        { error: "Provide repo in owner/repo format" },
        { status: 400 }
      );
    }
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "Personal-Assistant",
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(
      `https://api.github.com/repos/${repo}/commits?since=${date}T00:00:00Z&until=${date}T23:59:59Z&per_page=25`,
      { headers, cache: "no-store" }
    );
    if (!res.ok) {
      return NextResponse.json(
        { error: `GitHub API error (${res.status})` },
        { status: 400 }
      );
    }
    const commits = (await res.json()) as Array<{
      sha: string;
      commit?: { message?: string };
    }>;
    const suggestions = commits.map((c) => {
      const msg = (c.commit?.message || "").split("\n")[0].trim();
      const ticket = extractTicketKey(msg);
      return {
        id: c.sha.slice(0, 7),
        task: msg,
        ticket,
        minutes: 30,
      };
    });
    return NextResponse.json({ date, suggestions });
  }

  const settings = await getCalendarSettings(user.userId);
  const gcal = await listGoogleCalendarEvents(user.userId, {
    calendarId: settings.googleCalendarId || "primary",
    startDate: date,
    endDate: date,
  });

  if (!gcal.connected) {
    return NextResponse.json({
      connected: false,
      date,
      meetingDrafts: [],
      attendanceSuggestion: null,
    });
  }

  const meetingDrafts = gcal.events
    .filter((ev) => !ev.isAllDay && ev.durationMinutes > 0)
    .map((ev) => ({
      id: ev.id,
      task: ev.summary || "Meeting",
      minutes: ev.durationMinutes,
      start: ev.start,
      end: ev.end,
    }));

  let attendanceSuggestion: { status: string; reason: string } | null = null;
  for (const ev of gcal.events) {
    const s = (ev.summary || "").toLowerCase();
    if (
      ev.eventType === "outOfOffice" ||
      /\b(ooo|out of office|pto|vacation|leave)\b/.test(s)
    ) {
      attendanceSuggestion = { status: "Leave", reason: ev.summary };
      break;
    }
    if (/\b(wfh|work from home|remote)\b/.test(s)) {
      attendanceSuggestion = { status: "WFH", reason: ev.summary };
      break;
    }
    if (/\b(on-site|onsite|in office)\b/.test(s)) {
      attendanceSuggestion = { status: "WFO", reason: ev.summary };
      break;
    }
  }

  return NextResponse.json({
    connected: true,
    date,
    meetingDrafts,
    attendanceSuggestion,
  });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();

    if (body.mode === "biometric_import") {
      const csvText = typeof body.csv === "string" ? body.csv : "";
      const lines = csvText
        .split(/\r?\n/)
        .map((l: string) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        return NextResponse.json(
          { error: "CSV must have a header and at least one row" },
          { status: 400 }
        );
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const dateIdx = headers.findIndex((h) => h.includes("date"));
      const inIdx = headers.findIndex(
        (h) => h.includes("in") || h.includes("start")
      );
      const outIdx = headers.findIndex(
        (h) => h.includes("out") || h.includes("end")
      );
      if (dateIdx === -1 || (inIdx === -1 && outIdx === -1)) {
        return NextResponse.json(
          { error: "CSV must include Date and Check In / Check Out columns" },
          { status: 400 }
        );
      }

      const db = await getDb();
      let updated = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const iso = normalizeCsvDate(cols[dateIdx] ?? "");
        if (!iso) continue;
        const checkIn = inIdx !== -1 ? (cols[inIdx] ?? "").trim() : "";
        const checkOut = outIdx !== -1 ? (cols[outIdx] ?? "").trim() : "";
        const existing = await db
          .prepare(
            "SELECT status, note FROM calendar_entries WHERE user_id = ? AND date = ?"
          )
          .get<{ status: string; note: string }>(user.userId, iso);
        await upsertCalendarEntry({
          userId: user.userId,
          date: iso,
          status: (existing?.status as "WFO") || "WFO",
          note: existing?.note || "Biometric punch import",
          checkIn: checkIn || undefined,
          checkOut: checkOut || undefined,
        });
        updated++;
      }

      await logActivity(
        user.userId,
        "import",
        `Imported biometric punches for ${updated} day(s)`
      );
      return NextResponse.json({ ok: true, updated });
    }

    if (body.mode === "slack_status") {
      const token = typeof body.token === "string" ? body.token.trim() : "";
      const statusText =
        typeof body.statusText === "string" ? body.statusText.trim() : "Working";
      const statusEmoji =
        typeof body.statusEmoji === "string" ? body.statusEmoji : ":office:";
      if (!token) {
        return NextResponse.json(
          { error: "Slack User OAuth Token is required" },
          { status: 400 }
        );
      }
      const res = await fetch("https://slack.com/api/users.profile.set", {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          profile: {
            status_text: statusText,
            status_emoji: statusEmoji,
          },
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!json.ok) {
        return NextResponse.json(
          { error: json.error || "Slack API rejected status update" },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported mode" }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Integration action failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
