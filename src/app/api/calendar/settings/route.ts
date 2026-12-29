import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  AppTheme,
  CALENDAR_STATUSES,
  CalendarStatus,
  DEFAULT_REQUIRED_HOURS,
} from "@/lib/calendar";
import { getCalendarSettings, saveCalendarSettings } from "@/lib/calendar-repo";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await getCalendarSettings(user.userId));
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const patch: Record<string, unknown> = {};

    if (typeof body.sprintAnchorDate === "string") {
      patch.sprintAnchorDate = body.sprintAnchorDate;
    }
    if (body.sprintAnchorNumber !== undefined) {
      patch.sprintAnchorNumber = Number(body.sprintAnchorNumber);
    }
    if (body.sprintLengthDays !== undefined) {
      patch.sprintLengthDays = Math.max(1, Number(body.sprintLengthDays));
    }
    if (body.monthlyLeaveCredit !== undefined) {
      patch.monthlyLeaveCredit = Number(body.monthlyLeaveCredit);
    }
    if (body.openingBalance !== undefined) {
      patch.openingBalance = Number(body.openingBalance);
    }
    if (
      typeof body.defaultWeekdayStatus === "string" &&
      CALENDAR_STATUSES.includes(body.defaultWeekdayStatus as CalendarStatus)
    ) {
      patch.defaultWeekdayStatus = body.defaultWeekdayStatus;
    }
    if (body.wfoTargetPercent !== undefined) {
      patch.wfoTargetPercent = Math.min(
        100,
        Math.max(0, Number(body.wfoTargetPercent))
      );
    }
    if (body.paymentCycleStartDay !== undefined) {
      patch.paymentCycleStartDay = Math.min(
        28,
        Math.max(1, Number(body.paymentCycleStartDay))
      );
    }
    if (body.allowedWfhPerCycle !== undefined) {
      patch.allowedWfhPerCycle = Math.max(0, Number(body.allowedWfhPerCycle));
    }
    if (body.allowedEarlyCheckoutPerCycle !== undefined) {
      patch.allowedEarlyCheckoutPerCycle = Math.max(
        0,
        Number(body.allowedEarlyCheckoutPerCycle)
      );
    }
    if (body.allowedLateCheckinPerCycle !== undefined) {
      patch.allowedLateCheckinPerCycle = Math.max(
        0,
        Number(body.allowedLateCheckinPerCycle)
      );
    }
    if (body.allowedLeavesPerCycle !== undefined) {
      patch.allowedLeavesPerCycle = Math.max(
        0,
        Number(body.allowedLeavesPerCycle)
      );
    }
    if (
      typeof body.theme === "string" &&
      ["light", "slate", "midnight", "warm"].includes(body.theme)
    ) {
      patch.theme = body.theme as AppTheme;
    }
    if (
      body.requiredHoursByStatus &&
      typeof body.requiredHoursByStatus === "object"
    ) {
      const sanitized: Record<CalendarStatus, number> = {
        ...DEFAULT_REQUIRED_HOURS,
      };
      for (const st of CALENDAR_STATUSES) {
        const val = (body.requiredHoursByStatus as Record<string, unknown>)[st];
        if (val !== undefined && !Number.isNaN(Number(val))) {
          sanitized[st] = Math.min(24, Math.max(0, Number(val)));
        }
      }
      patch.requiredHoursByStatus = sanitized;
    }

    if (body.officeHoursLimit !== undefined) {
      patch.officeHoursLimit = Math.min(
        24,
        Math.max(1, Number(body.officeHoursLimit))
      );
    }
    if (body.compOffValidityDays !== undefined) {
      patch.compOffValidityDays = Math.min(
        365,
        Math.max(1, Math.round(Number(body.compOffValidityDays)))
      );
    }
    if (
      typeof body.lateCheckinTime === "string" &&
      /^\d{1,2}:\d{2}$/.test(body.lateCheckinTime.trim())
    ) {
      patch.lateCheckinTime = body.lateCheckinTime.trim();
    }
    if (body.earlyCheckoutMinHours !== undefined) {
      patch.earlyCheckoutMinHours = Math.min(
        24,
        Math.max(0.5, Number(body.earlyCheckoutMinHours))
      );
    }
    if (body.earlyCheckoutPrecedesLateCheckin !== undefined) {
      patch.earlyCheckoutPrecedesLateCheckin = Boolean(
        body.earlyCheckoutPrecedesLateCheckin
      );
    }
    if (body.googleCalendarAutoSync !== undefined) {
      patch.googleCalendarAutoSync = Boolean(body.googleCalendarAutoSync);
    }
    if (
      typeof body.googleCalendarId === "string" &&
      body.googleCalendarId.trim()
    ) {
      patch.googleCalendarId = body.googleCalendarId.trim();
    }
    if (body.annualCycleStartMonth !== undefined) {
      patch.annualCycleStartMonth = Math.min(
        12,
        Math.max(0, Math.round(Number(body.annualCycleStartMonth)))
      );
    }
    if (body.annualCycleUsePayoutCycle !== undefined) {
      patch.annualCycleUsePayoutCycle = Boolean(body.annualCycleUsePayoutCycle);
    }
    if (body.maxLeaveCarryForward !== undefined) {
      patch.maxLeaveCarryForward = Math.min(
        365,
        Math.max(0, Number(body.maxLeaveCarryForward))
      );
    }
    if (body.includeCompOffInLeaveQuota !== undefined) {
      patch.includeCompOffInLeaveQuota = Boolean(
        body.includeCompOffInLeaveQuota
      );
    }
    if (typeof body.portalName === "string") {
      patch.portalName = body.portalName.trim();
    }
    if (typeof body.portalUrl === "string") {
      patch.portalUrl = body.portalUrl.trim();
    }

    const updated = await saveCalendarSettings(user.userId, patch);
    return NextResponse.json(updated);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
