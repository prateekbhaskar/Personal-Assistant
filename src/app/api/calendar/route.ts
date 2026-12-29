import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  AnnualSummary,
  CALENDAR_STATUSES,
  CalendarStatus,
  computeCompOffCredits,
  formatIsoDate,
  getPaymentCycleKey,
  MonthMode,
  summarizeDays,
} from "@/lib/calendar";
import {
  batchUpsertEntries,
  bulkUpsertCalendarRange,
  clearCalendarEntries,
  getCalendarSettings,
  getComputedTimeline,
  getGoogleEventId,
  isDateCycleLocked,
  setGoogleEventId,
  upsertCalendarEntry,
} from "@/lib/calendar-repo";
import { syncAttendanceStatusToGoogleCalendar } from "@/lib/google-calendar";
import { logActivity } from "@/lib/activity";
import { hasPermission, getUserAccessContext } from "@/lib/org";
import { emitOrgWebhook } from "@/lib/webhooks";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const month = searchParams.get("month") ?? undefined;
  const modeParam = searchParams.get("mode");
  const mode: MonthMode = modeParam === "cycle" ? "cycle" : "calendar";
  const startMonth = searchParams.get("startMonth") ?? undefined;
  const endMonth = searchParams.get("endMonth") ?? undefined;
  const plannerMonth = searchParams.get("plannerMonth") ?? undefined;
  const plannerEndMonth = searchParams.get("plannerEndMonth") ?? undefined;

  const {
    settings,
    days,
    activeRange,
    activeCycleOverridden,
    activeCycleOverlaps,
  } = await getComputedTimeline(user.userId, {
    month,
    mode,
    startMonth,
    endMonth,
    plannerMonth,
    plannerEndMonth,
  });

  const monthMap = new Map<string, typeof days>();
  const cycleMap = new Map<string, typeof days>();
  const sprintMap = new Map<number, typeof days>();
  const annualMap = new Map<string, typeof days>();

  for (const d of days) {
    const monthKey = d.date.slice(0, 7);
    const mArr = monthMap.get(monthKey) ?? [];
    mArr.push(d);
    monthMap.set(monthKey, mArr);

    const cArr = cycleMap.get(d.paymentCycleKey) ?? [];
    cArr.push(d);
    cycleMap.set(d.paymentCycleKey, cArr);

    const sArr = sprintMap.get(d.sprint) ?? [];
    sArr.push(d);
    sprintMap.set(d.sprint, sArr);

    if (d.annualCycleKey) {
      const aArr = annualMap.get(d.annualCycleKey) ?? [];
      aArr.push(d);
      annualMap.set(d.annualCycleKey, aArr);
    }
  }

  const monthlySummaries = Array.from(monthMap.entries())
    .map(([key, mDays]) => summarizeDays(key, mDays))
    .reverse();

  const cycleSummaries = Array.from(cycleMap.entries())
    .map(([key, cDays]) => summarizeDays(key, cDays))
    .reverse();

  const sprintSummaries = Array.from(sprintMap.entries())
    .map(([sprint, sDays]) => summarizeDays(`Sprint ${sprint}`, sDays))
    .reverse();

  const annualSummaries: AnnualSummary[] = Array.from(annualMap.entries())
    .map(([key, aDays]) => {
      const base = summarizeDays(key, aDays);
      const first = aDays[0];
      const last = aDays[aDays.length - 1];
      const openingBalance = Number(
        (first.balance + first.leaveUsed - first.leaveCredit).toFixed(2)
      );
      const creditedTotal = Number(
        aDays.reduce((sum, d) => sum + d.leaveCredit, 0).toFixed(2)
      );
      const closingBalance = last.balance;
      const lapsedLeaves = Number(
        aDays.reduce((sum, d) => sum + d.lapsedLeaves, 0).toFixed(2)
      );
      const carriedForward = Number(
        Math.max(0, closingBalance - lapsedLeaves).toFixed(2)
      );
      return {
        ...base,
        startDate: first.date,
        endDate: last.date,
        openingBalance,
        creditedTotal,
        closingBalance,
        carriedForward,
        lapsedLeaves,
      };
    })
    .reverse();

  const todayIso = formatIsoDate(new Date());
  const todayEntry = days.find((d) => d.date === todayIso) ?? null;
  const todayCycleKey = getPaymentCycleKey(
    todayIso,
    settings.paymentCycleStartDay
  );
  const compOffCredits = computeCompOffCredits(
    days,
    settings.compOffValidityDays,
    todayIso
  );

  return NextResponse.json({
    today: todayIso,
    todayEntry,
    todayCycleKey,
    activeRange,
    activeCycleOverridden,
    activeCycleOverlaps,
    mode,
    settings,
    days,
    compOffCredits,
    monthlySummaries,
    cycleSummaries,
    sprintSummaries,
    annualSummaries,
  });
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!(await hasPermission(user.userId, "attendance.clear"))) {
      return NextResponse.json({ error: "Action revoked by admin" }, { status: 403 });
    }
    const body = await request.json();

    if (body.mode === "bulk") {
      if (!(await hasPermission(user.userId, "attendance.bulk_edit"))) {
        return NextResponse.json({ error: "Action revoked by admin" }, { status: 403 });
      }
      const { startDate, endDate, status, note, skipWeekends } = body;
      if (!startDate || !endDate || !CALENDAR_STATUSES.includes(status)) {
        return NextResponse.json(
          { error: "Invalid bulk update payload" },
          { status: 400 }
        );
      }
      await bulkUpsertCalendarRange({
        userId: user.userId,
        startDate,
        endDate,
        status: status as CalendarStatus,
        note: typeof note === "string" ? note : "",
        skipWeekends: Boolean(skipWeekends),
      });
      await logActivity(user.userId, "attendance", `Bulk set ${startDate} to ${endDate} as ${status}`);
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "apply_plan" && Array.isArray(body.entries)) {
      const valid = body.entries.filter(
        (e: { date?: string; status?: string }) =>
          typeof e.date === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
          CALENDAR_STATUSES.includes(e.status as CalendarStatus)
      );
      await batchUpsertEntries(user.userId, valid);
      await logActivity(user.userId, "attendance", `Applied attendance plan (${valid.length} days)`);
      return NextResponse.json({ ok: true, count: valid.length });
    }

    const {
      date,
      status,
      note,
      earlyCheckout,
      lateCheckin,
      creditOverride,
      checkIn,
      checkOut,
      compOffSourceDate,
    } = body;
    if (!date || !CALENDAR_STATUSES.includes(status)) {
      return NextResponse.json(
        { error: "Invalid date or status" },
        { status: 400 }
      );
    }
    if (!(await hasPermission(user.userId, "attendance.edit"))) {
      return NextResponse.json({ error: "Action revoked by admin" }, { status: 403 });
    }
    if (await isDateCycleLocked(user.userId, date)) {
      return NextResponse.json(
        { error: "This payment cycle is locked/frozen by an admin." },
        { status: 423 }
      );
    }

    await upsertCalendarEntry({
      userId: user.userId,
      date,
      status: status as CalendarStatus,
      note: typeof note === "string" ? note : "",
      earlyCheckout: Boolean(earlyCheckout),
      lateCheckin: Boolean(lateCheckin),
      creditOverride:
        creditOverride === null ||
        creditOverride === undefined ||
        creditOverride === ""
          ? null
          : Number(creditOverride),
      checkIn: typeof checkIn === "string" ? checkIn : undefined,
      checkOut: typeof checkOut === "string" ? checkOut : undefined,
      compOffSourceDate:
        typeof compOffSourceDate === "string" ? compOffSourceDate : undefined,
    });

    let googleSync: { ok: boolean; mode?: string; error?: string } | undefined;
    const settings = await getCalendarSettings(user.userId);
    if (settings.googleCalendarAutoSync) {
      const existingEventId = await getGoogleEventId(user.userId, date);
      const syncRes = await syncAttendanceStatusToGoogleCalendar(user.userId, {
        date,
        status: status as CalendarStatus,
        note: typeof note === "string" ? note : "",
        calendarId: settings.googleCalendarId || "primary",
        existingEventId,
      });
      if (syncRes.ok) {
        await setGoogleEventId(user.userId, date, syncRes.eventId);
      }
      googleSync = {
        ok: syncRes.ok,
        mode: syncRes.mode,
        error: syncRes.error,
      };
    }

    await logActivity(user.userId, "attendance", `Marked ${date} as ${status}`);
    const acc = await getUserAccessContext(user.userId, user.email);
    await emitOrgWebhook(acc.orgId, "attendance.updated", {
      userId: user.userId,
      email: user.email,
      date,
      status,
    });
    return NextResponse.json({ ok: true, googleSync });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save entry";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!(await hasPermission(user.userId, "attendance.clear"))) {
      return NextResponse.json({ error: "Action revoked by admin" }, { status: 403 });
    }
    const body = (await request.json().catch(() => ({}))) as {
      scope?: "range" | "all";
      startDate?: string;
      endDate?: string;
    };

    const deletedCount =
      body.scope === "range" && body.startDate && body.endDate
        ? await clearCalendarEntries(user.userId, {
            startDate: body.startDate,
            endDate: body.endDate,
          })
        : await clearCalendarEntries(user.userId);

    return NextResponse.json({ ok: true, deletedCount });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to clear calendar";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
