import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { MonthMode } from "@/lib/calendar";
import { getComputedTimeline } from "@/lib/calendar-repo";
import { getDb } from "@/lib/db";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const month = searchParams.get("month") ?? undefined;
  const mode: MonthMode =
    searchParams.get("mode") === "calendar" ? "calendar" : "cycle";

  const { settings, days, activeRange } = await getComputedTimeline(
    user.userId,
    { month, mode }
  );

  const startDate = searchParams.get("startDate") || activeRange.startDate;
  const endDate = searchParams.get("endDate") || activeRange.endDate;

  const db = await getDb();
  const wlRows = await db
    .prepare(
      "SELECT date, minutes, jira_worklog_id FROM worklog_entries WHERE user_id = ? AND date >= ? AND date <= ?"
    )
    .all<{ date: string; minutes: number; jira_worklog_id: string | null }>(
      user.userId,
      startDate,
      endDate
    );

  const localByDate = new Map<string, number>();
  const jiraByDate = new Map<string, number>();
  const pendingByDate = new Map<string, number>();

  for (const r of wlRows) {
    localByDate.set(r.date, (localByDate.get(r.date) ?? 0) + (r.minutes || 0));
    if (r.jira_worklog_id) {
      jiraByDate.set(r.date, (jiraByDate.get(r.date) ?? 0) + (r.minutes || 0));
    } else if ((r.minutes || 0) > 0) {
      pendingByDate.set(
        r.date,
        (pendingByDate.get(r.date) ?? 0) + (r.minutes || 0)
      );
    }
  }

  const rows = days
    .filter((d) => d.date >= startDate && d.date <= endDate)
    .map((d) => {
      const reqHours = settings.requiredHoursByStatus?.[d.status] ?? 0;
      const requiredMinutes = Math.round(reqHours * 60);
      const localMinutes = localByDate.get(d.date) ?? 0;
      const jiraMinutes = jiraByDate.get(d.date) ?? 0;
      const pendingMinutes = pendingByDate.get(d.date) ?? 0;
      return {
        date: d.date,
        dayName: d.dayName,
        status: d.status,
        checkIn: d.checkIn,
        checkOut: d.checkOut,
        requiredMinutes,
        localMinutes,
        jiraMinutes,
        pendingMinutes,
        gapMinutes: Math.max(0, requiredMinutes - localMinutes),
      };
    });

  return NextResponse.json({
    startDate,
    endDate,
    rows,
  });
}
