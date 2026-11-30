import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { formatIsoDate } from "@/lib/calendar";
import { getCalendarSettings } from "@/lib/calendar-repo";
import { getDb } from "@/lib/db";
import { listGoogleCalendarEvents } from "@/lib/google-calendar";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = formatIsoDate(new Date());
  const date = request.nextUrl.searchParams.get("date") || today;
  const startDate = request.nextUrl.searchParams.get("startDate") || date;
  const endDate = request.nextUrl.searchParams.get("endDate") || startDate;

  const settings = await getCalendarSettings(user.userId);
  const result = await listGoogleCalendarEvents(user.userId, {
    calendarId: settings.googleCalendarId || "primary",
    startDate,
    endDate,
  });

  const db = await getDb();
  const loggedRows = await db
    .prepare(
      "SELECT remarks, link, minutes FROM worklog_entries WHERE user_id = ? AND date >= ? AND date <= ?"
    )
    .all<{
      remarks: string;
      link: string;
      minutes: number;
    }>(user.userId, startDate, endDate);

  const loggedTotalMinutes = loggedRows.reduce(
    (sum, r) => sum + (Number(r.minutes) || 0),
    0
  );
  const loggedLinks = new Set(
    loggedRows.map((r) => (r.link || "").trim()).filter(Boolean)
  );
  const loggedRemarks = new Set(
    loggedRows.map((r) => (r.remarks || "").trim().toLowerCase()).filter(Boolean)
  );

  const enrichedEvents = result.events.map((ev) => {
    const byLink =
      (ev.htmlLink && loggedLinks.has(ev.htmlLink)) ||
      (ev.hangoutLink && loggedLinks.has(ev.hangoutLink));
    const bySummary = loggedRemarks.has(ev.summary.trim().toLowerCase());
    return {
      ...ev,
      alreadyLogged: Boolean(byLink || bySummary),
    };
  });

  return NextResponse.json({
    ...result,
    events: enrichedEvents,
    loggedTotalMinutes,
  });
}
