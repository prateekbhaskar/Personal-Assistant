import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  batchUpsertEntries,
  getCalendarSettings,
  getComputedTimeline,
  setGoogleEventId,
} from "@/lib/calendar-repo";
import { pullStatusesFromGoogleCalendar } from "@/lib/google-calendar";
import { logActivity } from "@/lib/activity";
import { hasPermission } from "@/lib/org";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await hasPermission(user.userId, "gcal.pull"))) {
    return NextResponse.json({ error: "Action revoked by admin" }, { status: 403 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      startDate?: string;
      endDate?: string;
      month?: string;
      mode?: "cycle" | "calendar";
    };
    const settings = await getCalendarSettings(user.userId);
    const { activeRange } = await getComputedTimeline(user.userId, {
      month: body.month,
      mode: body.mode === "cycle" ? "cycle" : "calendar",
    });

    const startDate = body.startDate || activeRange.startDate;
    const endDate = body.endDate || activeRange.endDate;

    const pulled = await pullStatusesFromGoogleCalendar(user.userId, {
      calendarId: settings.googleCalendarId || "primary",
      startDate,
      endDate,
    });

    if (!pulled.connected) {
      return NextResponse.json(
        { error: "Google Calendar is not connected" },
        { status: 400 }
      );
    }
    if (pulled.error) {
      return NextResponse.json({ error: pulled.error }, { status: 400 });
    }

    if (pulled.items.length > 0) {
      await batchUpsertEntries(
        user.userId,
        pulled.items.map((it) => ({
          date: it.date,
          status: it.status,
          note: it.note,
        }))
      );
      for (const it of pulled.items) {
        await setGoogleEventId(user.userId, it.date, it.googleEventId);
      }
    }

    await logActivity(
      user.userId,
      "google",
      `Pulled ${pulled.items.length} status(es) from Google Calendar (${startDate} to ${endDate})`
    );

    return NextResponse.json({
      ok: true,
      pulledCount: pulled.items.length,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to pull Google statuses";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
