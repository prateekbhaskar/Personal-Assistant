import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  getCalendarSettings,
  getComputedTimeline,
  getGoogleEventId,
  setGoogleEventId,
  upsertCalendarEntry,
} from "@/lib/calendar-repo";
import { syncAttendanceStatusToGoogleCalendar } from "@/lib/google-calendar";
import { logActivity } from "@/lib/activity";
import { hasPermission } from "@/lib/org";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await hasPermission(user.userId, "gcal.sync"))) {
    return NextResponse.json({ error: "Action revoked by admin" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const startDate =
      typeof body.startDate === "string" ? body.startDate : undefined;
    const endDate = typeof body.endDate === "string" ? body.endDate : undefined;
    const month = typeof body.month === "string" ? body.month : undefined;
    const mode = body.mode === "cycle" ? "cycle" : "calendar";

    const settings = await getCalendarSettings(user.userId);
    const { days, activeRange } = await getComputedTimeline(user.userId, {
      month,
      mode,
    });

    const from = startDate || activeRange.startDate;
    const to = endDate || activeRange.endDate;
    const targetDays = days.filter((d) => d.date >= from && d.date <= to);

    let workspaceCount = 0;
    let personalCount = 0;
    let deletedCount = 0;
    const errors: string[] = [];

    for (const d of targetDays) {
      if (d.status === "WO" && !(await getGoogleEventId(user.userId, d.date))) {
        continue;
      }
      if (!d.isPersisted) {
        await upsertCalendarEntry({
          userId: user.userId,
          date: d.date,
          status: d.status,
          note: d.note,
          earlyCheckout: d.earlyCheckout,
          lateCheckin: d.lateCheckin,
        });
      }
      const existingEventId = await getGoogleEventId(user.userId, d.date);
      const res = await syncAttendanceStatusToGoogleCalendar(user.userId, {
        date: d.date,
        status: d.status,
        note: d.note,
        calendarId: settings.googleCalendarId || "primary",
        existingEventId,
      });

      if (res.ok) {
        await setGoogleEventId(user.userId, d.date, res.eventId);
        if (res.mode === "workspace") workspaceCount += 1;
        else if (res.mode === "personal_fallback") personalCount += 1;
        else if (res.mode === "deleted") deletedCount += 1;
      } else if (res.error) {
        errors.push(`${d.date}: ${res.error}`);
      }
    }

    await logActivity(
      user.userId,
      "google",
      `Synced ${workspaceCount + personalCount} day(s) to Google Calendar (${from} to ${to})`
    );

    return NextResponse.json({
      ok: true,
      syncedCount: workspaceCount + personalCount,
      workspaceCount,
      personalCount,
      deletedCount,
      errors: errors.slice(0, 5),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to sync statuses";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
