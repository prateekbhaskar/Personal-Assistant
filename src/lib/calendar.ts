export const CALENDAR_STATUSES = [
  "WFO",
  "WFH",
  "WO",
  "Holiday",
  "Leave",
  "HD",
  "CO+",
  "CO-",
] as const;

export type CalendarStatus = (typeof CALENDAR_STATUSES)[number];

export type MonthMode = "calendar" | "cycle";

export type AppTheme = "light" | "slate" | "midnight" | "warm";

export interface CalendarSettings {
  sprintAnchorDate: string;
  sprintAnchorNumber: number;
  sprintLengthDays: number;
  monthlyLeaveCredit: number;
  openingBalance: number;
  defaultWeekdayStatus: CalendarStatus;
  wfoTargetPercent: number;
  paymentCycleStartDay: number; // e.g., 25 means 25th of prev month to 24th of current month
  allowedWfhPerCycle: number;
  allowedEarlyCheckoutPerCycle: number;
  allowedLateCheckinPerCycle: number;
  allowedLeavesPerCycle: number;
  theme: AppTheme;
  officeHoursLimit: number;
  compOffValidityDays: number;
  lateCheckinTime: string;
  earlyCheckoutMinHours: number;
  earlyCheckoutPrecedesLateCheckin: boolean;
  googleCalendarAutoSync: boolean;
  googleCalendarId: string;
  annualCycleStartMonth: number; // 0 = rolling (no cap), 1-12 = start month (1 = Jan)
  annualCycleUsePayoutCycle: boolean;
  maxLeaveCarryForward: number;
  includeCompOffInLeaveQuota: boolean;
  requiredHoursByStatus: Record<CalendarStatus, number>;
  portalName?: string;
  portalUrl?: string;
}

export const DEFAULT_REQUIRED_HOURS: Record<CalendarStatus, number> = {
  WFO: 8,
  WFH: 8,
  WO: 0,
  Holiday: 0,
  Leave: 0,
  HD: 5,
  "CO+": 4,
  "CO-": 0,
};

export const DEFAULT_SETTINGS: CalendarSettings = {
  sprintAnchorDate: "2024-10-08",
  sprintAnchorNumber: 94,
  sprintLengthDays: 14,
  monthlyLeaveCredit: 2,
  openingBalance: 14.25,
  defaultWeekdayStatus: "WFO",
  wfoTargetPercent: 50,
  paymentCycleStartDay: 25,
  allowedWfhPerCycle: 8,
  allowedEarlyCheckoutPerCycle: 2,
  allowedLateCheckinPerCycle: 2,
  allowedLeavesPerCycle: 2,
  theme: "light",
  officeHoursLimit: 9,
  compOffValidityDays: 29,
  lateCheckinTime: "10:30",
  earlyCheckoutMinHours: 7,
  earlyCheckoutPrecedesLateCheckin: true,
  googleCalendarAutoSync: false,
  googleCalendarId: "primary",
  annualCycleStartMonth: 1,
  annualCycleUsePayoutCycle: true,
  maxLeaveCarryForward: 24,
  includeCompOffInLeaveQuota: true,
  requiredHoursByStatus: DEFAULT_REQUIRED_HOURS,
};

export interface CalendarEntryRow {
  date: string;
  status: CalendarStatus;
  note: string;
  credit_override: number | null;
  early_checkout: number;
  late_checkin: number;
  check_in?: string;
  check_out?: string;
  comp_off_source_date?: string;
  updated_at: string;
}

export interface ComputedCalendarDay {
  date: string;
  dayName: string;
  sprint: number;
  status: CalendarStatus;
  note: string;
  earlyCheckout: boolean;
  lateCheckin: boolean;
  checkIn: string;
  checkOut: string;
  compOffSourceDate: string;
  availableCompOffCount: number;
  leaveUsed: number;
  leaveCredit: number;
  creditOverride: number | null;
  balance: number;
  isWeekend: boolean;
  isMonthEnd: boolean;
  isPersisted: boolean;
  paymentCycleKey: string; // YYYY-MM label of the payment cycle
  annualCycleKey: string;
  lapsedLeaves: number;
}

export interface AnnualSummary extends PeriodSummary {
  startDate: string;
  endDate: string;
  openingBalance: number;
  creditedTotal: number;
  closingBalance: number;
  carriedForward: number;
  lapsedLeaves: number;
}

export interface CompOffCreditInfo {
  earnedDate: string;
  expiresDate: string;
  note: string;
  status: "available" | "used" | "lapsed";
  usedOnDate: string | null;
}

export interface PeriodSummary {
  label: string;
  WFH: number;
  WFO: number;
  WO: number;
  Holiday: number;
  Leave: number;
  HD: number;
  "CO+": number;
  "CO-": number;
  earlyCheckout: number;
  lateCheckin: number;
  leaveUsedTotal: number;
  total: number;
  wfoRate: number;
}

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return formatIsoDate(d);
}

export function diffDays(aIso: string, bIso: string): number {
  const a = parseIsoDate(aIso).getTime();
  const b = parseIsoDate(bIso).getTime();
  return Math.round((b - a) / 86400000);
}

export function isLastDayOfMonth(iso: string): boolean {
  const d = parseIsoDate(iso);
  const next = new Date(d.getTime());
  next.setUTCDate(next.getUTCDate() + 1);
  return next.getUTCMonth() !== d.getUTCMonth();
}

export function getMonthDateRange(monthKey: string): {
  startDate: string;
  endDate: string;
} {
  const [y, m] = monthKey.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 0));
  return {
    startDate: formatIsoDate(start),
    endDate: formatIsoDate(end),
  };
}

export function getPaymentCycleRange(
  cycleKey: string,
  cycleStartDay: number
): { startDate: string; endDate: string } {
  const [y, m] = cycleKey.split("-").map(Number);
  if (cycleStartDay <= 1) {
    return getMonthDateRange(cycleKey);
  }
  const prevMonthDays = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const clampedStartDay = Math.min(cycleStartDay, prevMonthDays);
  const start = new Date(Date.UTC(y, m - 2, clampedStartDay));

  const curMonthDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const clampedEndDay = Math.min(cycleStartDay - 1, curMonthDays);
  const end = new Date(Date.UTC(y, m - 1, clampedEndDay));

  return {
    startDate: formatIsoDate(start),
    endDate: formatIsoDate(end),
  };
}

export interface PaymentCycleOverride {
  cycleKey: string;
  startDate: string;
  endDate: string;
}

export interface CycleOverlapWarning {
  adjacentCycleKey: string;
  adjacentRange: { startDate: string; endDate: string };
  direction: "previous" | "next";
  overlapStart: string;
  overlapEnd: string;
  message: string;
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}`;
}

export function getEffectivePaymentCycleRange(
  cycleKey: string,
  cycleStartDay: number,
  overrides: Map<string, PaymentCycleOverride>
): { startDate: string; endDate: string; isOverridden: boolean } {
  const ov = overrides.get(cycleKey);
  if (ov) {
    return { startDate: ov.startDate, endDate: ov.endDate, isOverridden: true };
  }
  const def = getPaymentCycleRange(cycleKey, cycleStartDay);
  return { ...def, isOverridden: false };
}

export function detectCycleOverlaps(
  cycleKey: string,
  startDate: string,
  endDate: string,
  cycleStartDay: number,
  overrides: Map<string, PaymentCycleOverride>
): CycleOverlapWarning[] {
  const warnings: CycleOverlapWarning[] = [];
  const prevKey = shiftMonthKey(cycleKey, -1);
  const nextKey = shiftMonthKey(cycleKey, 1);

  const prevRange = getEffectivePaymentCycleRange(
    prevKey,
    cycleStartDay,
    overrides
  );
  if (startDate <= prevRange.endDate && prevRange.startDate <= endDate) {
    const overlapStart =
      startDate > prevRange.startDate ? startDate : prevRange.startDate;
    const overlapEnd =
      endDate < prevRange.endDate ? endDate : prevRange.endDate;
    warnings.push({
      adjacentCycleKey: prevKey,
      adjacentRange: {
        startDate: prevRange.startDate,
        endDate: prevRange.endDate,
      },
      direction: "previous",
      overlapStart,
      overlapEnd,
      message: `Overlaps with previous cycle ${prevKey} (${prevRange.startDate} to ${prevRange.endDate}) on ${overlapStart} – ${overlapEnd}`,
    });
  }

  const nextRange = getEffectivePaymentCycleRange(
    nextKey,
    cycleStartDay,
    overrides
  );
  if (startDate <= nextRange.endDate && nextRange.startDate <= endDate) {
    const overlapStart =
      startDate > nextRange.startDate ? startDate : nextRange.startDate;
    const overlapEnd =
      endDate < nextRange.endDate ? endDate : nextRange.endDate;
    warnings.push({
      adjacentCycleKey: nextKey,
      adjacentRange: {
        startDate: nextRange.startDate,
        endDate: nextRange.endDate,
      },
      direction: "next",
      overlapStart,
      overlapEnd,
      message: `Overlaps with next cycle ${nextKey} (${nextRange.startDate} to ${nextRange.endDate}) on ${overlapStart} – ${overlapEnd}`,
    });
  }

  return warnings;
}

export function getPaymentCycleKey(iso: string, cycleStartDay: number): string {
  if (cycleStartDay <= 1) return iso.slice(0, 7);
  const [y, m, d] = iso.split("-").map(Number);
  if (d >= cycleStartDay) {
    const next = new Date(Date.UTC(y, m, 1));
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(
      2,
      "0"
    )}`;
  }
  return `${y}-${String(m).padStart(2, "0")}`;
}

export function getSprintNumber(iso: string, settings: CalendarSettings): number {
  const delta = diffDays(settings.sprintAnchorDate, iso);
  return (
    settings.sprintAnchorNumber + Math.floor(delta / settings.sprintLengthDays)
  );
}

export function computeLeaveUsed(status: CalendarStatus): number {
  if (status === "Leave" || status === "CO-") return 1;
  if (status === "HD") return 0.5;
  return 0;
}

export function computeLeaveCredit(
  iso: string,
  status: CalendarStatus,
  monthlyCredit: number,
  creditOverride: number | null
): number {
  if (creditOverride !== null && creditOverride !== undefined) {
    return creditOverride;
  }
  const monthEndCredit = isLastDayOfMonth(iso) ? monthlyCredit : 0;
  const compOffCredit = status === "CO+" ? 1 : 0;
  return monthEndCredit + compOffCredit;
}

export function resolveCycleKeyForDate(
  iso: string,
  cycleStartDay: number,
  overrides?: Map<string, PaymentCycleOverride>
): string {
  if (overrides && overrides.size > 0) {
    for (const ov of overrides.values()) {
      if (iso >= ov.startDate && iso <= ov.endDate) {
        return ov.cycleKey;
      }
    }
  }
  return getPaymentCycleKey(iso, cycleStartDay);
}

export function getAnnualCycleKey(
  iso: string,
  paymentCycleKey: string,
  settings: Pick<
    CalendarSettings,
    "annualCycleStartMonth" | "annualCycleUsePayoutCycle"
  >
): string {
  const startMonth = settings.annualCycleStartMonth;
  if (!startMonth || startMonth <= 0) return "";
  const effectiveYm = settings.annualCycleUsePayoutCycle
    ? paymentCycleKey
    : iso.slice(0, 7);
  const [y, m] = effectiveYm.split("-").map(Number);
  if (startMonth === 1) {
    return String(y);
  }
  return m >= startMonth ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

export function buildCalendarTimeline(
  persistedRows: CalendarEntryRow[],
  settings: CalendarSettings,
  rangeStartDate: string,
  rangeEndDate: string,
  cycleOverrides?: Map<string, PaymentCycleOverride>
): ComputedCalendarDay[] {
  const map = new Map<string, CalendarEntryRow>();
  for (const row of persistedRows) {
    map.set(row.date, row);
  }

  const earliestPersisted =
    persistedRows.length > 0 ? persistedRows[0].date : rangeStartDate;
  const latestPersisted =
    persistedRows.length > 0
      ? persistedRows[persistedRows.length - 1].date
      : rangeEndDate;

  const startDate =
    earliestPersisted < rangeStartDate ? earliestPersisted : rangeStartDate;
  const endDate =
    latestPersisted > rangeEndDate ? latestPersisted : rangeEndDate;

  const totalDays = Math.max(0, diffDays(startDate, endDate)) + 1;
  const days: ComputedCalendarDay[] = [];
  let runningBalance = settings.openingBalance;
  let prevAnnualKey = "";
  const maxCarry = Math.max(0, settings.maxLeaveCarryForward ?? 24);

  for (let i = 0; i < totalDays; i++) {
    const iso = addDays(startDate, i);
    const dt = parseIsoDate(iso);
    const dow = dt.getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    const row = map.get(iso);

    const status: CalendarStatus = row
      ? (row.status as CalendarStatus)
      : isWeekend
        ? "WO"
        : settings.defaultWeekdayStatus;

    const paymentCycleKey = resolveCycleKeyForDate(
      iso,
      settings.paymentCycleStartDay,
      cycleOverrides
    );
    const annualCycleKey = getAnnualCycleKey(iso, paymentCycleKey, settings);

    if (
      i > 0 &&
      settings.annualCycleStartMonth > 0 &&
      annualCycleKey &&
      prevAnnualKey &&
      annualCycleKey !== prevAnnualKey
    ) {
      if (runningBalance > maxCarry) {
        const lapsed = Number((runningBalance - maxCarry).toFixed(2));
        days[days.length - 1].lapsedLeaves = lapsed;
        runningBalance = maxCarry;
      }
    }
    prevAnnualKey = annualCycleKey;

    const leaveUsed = computeLeaveUsed(status);
    const leaveCredit = computeLeaveCredit(
      iso,
      status,
      settings.monthlyLeaveCredit,
      row ? row.credit_override : null
    );
    runningBalance = Number((runningBalance - leaveUsed + leaveCredit).toFixed(2));

    days.push({
      date: iso,
      dayName: DAY_NAMES[dow],
      sprint: getSprintNumber(iso, settings),
      status,
      note: row?.note ?? "",
      earlyCheckout: Boolean(row?.early_checkout),
      lateCheckin: Boolean(row?.late_checkin),
      checkIn: row?.check_in ?? "",
      checkOut: row?.check_out ?? "",
      compOffSourceDate: row?.comp_off_source_date ?? "",
      availableCompOffCount: 0,
      leaveUsed,
      leaveCredit,
      creditOverride: row ? row.credit_override : null,
      balance: runningBalance,
      isWeekend,
      isMonthEnd: isLastDayOfMonth(iso),
      isPersisted: Boolean(row),
      paymentCycleKey,
      annualCycleKey,
      lapsedLeaves: 0,
    });
  }

  // Compute Comp Off+ credits and per-day available count
  const validityDays = Math.max(1, settings.compOffValidityDays || 29);
  const credits: Array<{
    earnedDate: string;
    expiresDate: string;
    usedOnDate: string | null;
  }> = [];

  for (const d of days) {
    if (d.status === "CO+") {
      credits.push({
        earnedDate: d.date,
        expiresDate: addDays(d.date, validityDays),
        usedOnDate: null,
      });
    }
  }

  for (const d of days) {
    if (d.status !== "CO-") continue;
    let matched = d.compOffSourceDate
      ? credits.find(
          (c) =>
            c.earnedDate === d.compOffSourceDate &&
            c.usedOnDate === null &&
            c.earnedDate <= d.date &&
            d.date <= c.expiresDate
        )
      : undefined;
    if (!matched) {
      matched = credits.find(
        (c) =>
          c.usedOnDate === null &&
          c.earnedDate <= d.date &&
          d.date <= c.expiresDate
      );
    }
    if (matched) {
      matched.usedOnDate = d.date;
    }
  }

  for (const d of days) {
    d.availableCompOffCount = credits.filter(
      (c) =>
        c.earnedDate <= d.date &&
        d.date <= c.expiresDate &&
        (c.usedOnDate === null || c.usedOnDate > d.date)
    ).length;
  }

  return days;
}

export function computeCompOffCredits(
  days: ComputedCalendarDay[],
  validityDays: number,
  referenceDate: string
): CompOffCreditInfo[] {
  const validDays = Math.max(1, validityDays || 29);
  const credits: Array<{
    earnedDate: string;
    expiresDate: string;
    note: string;
    usedOnDate: string | null;
  }> = [];

  for (const d of days) {
    if (d.status === "CO+") {
      credits.push({
        earnedDate: d.date,
        expiresDate: addDays(d.date, validDays),
        note: d.note,
        usedOnDate: null,
      });
    }
  }

  for (const d of days) {
    if (d.status !== "CO-") continue;
    let matched = d.compOffSourceDate
      ? credits.find(
          (c) =>
            c.earnedDate === d.compOffSourceDate &&
            c.usedOnDate === null &&
            c.earnedDate <= d.date &&
            d.date <= c.expiresDate
        )
      : undefined;
    if (!matched) {
      matched = credits.find(
        (c) =>
          c.usedOnDate === null &&
          c.earnedDate <= d.date &&
          d.date <= c.expiresDate
      );
    }
    if (matched) {
      matched.usedOnDate = d.date;
    }
  }

  return credits.map((c) => {
    let status: "available" | "used" | "lapsed" = "available";
    if (c.usedOnDate) {
      status = "used";
    } else if (referenceDate > c.expiresDate) {
      status = "lapsed";
    }
    return {
      earnedDate: c.earnedDate,
      expiresDate: c.expiresDate,
      note: c.note,
      status,
      usedOnDate: c.usedOnDate,
    };
  });
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function computeWorkedHours(
  checkIn: string,
  checkOut: string
): number | null {
  const inMin = parseTimeToMinutes(checkIn);
  const outMin = parseTimeToMinutes(checkOut);
  if (inMin === null || outMin === null || outMin <= inMin) return null;
  return Number(((outMin - inMin) / 60).toFixed(2));
}

export function evaluateAttendanceFlags(
  checkIn: string,
  checkOut: string,
  settings: Pick<
    CalendarSettings,
    | "lateCheckinTime"
    | "earlyCheckoutMinHours"
    | "earlyCheckoutPrecedesLateCheckin"
  >
): { lateCheckin: boolean; earlyCheckout: boolean } {
  const inMin = parseTimeToMinutes(checkIn);
  const outMin = parseTimeToMinutes(checkOut);
  const cutoffMin = parseTimeToMinutes(settings.lateCheckinTime);

  let lateCheckin =
    inMin !== null && cutoffMin !== null ? inMin > cutoffMin : false;
  const earlyCheckout =
    inMin !== null &&
    outMin !== null &&
    outMin > inMin &&
    (outMin - inMin) / 60 < settings.earlyCheckoutMinHours;

  if (earlyCheckout && settings.earlyCheckoutPrecedesLateCheckin) {
    lateCheckin = false;
  }

  return { lateCheckin, earlyCheckout };
}

export function summarizeDays(
  label: string,
  days: ComputedCalendarDay[]
): PeriodSummary {
  const summary: PeriodSummary = {
    label,
    WFH: 0,
    WFO: 0,
    WO: 0,
    Holiday: 0,
    Leave: 0,
    HD: 0,
    "CO+": 0,
    "CO-": 0,
    earlyCheckout: 0,
    lateCheckin: 0,
    leaveUsedTotal: 0,
    total: days.length,
    wfoRate: 0,
  };

  for (const d of days) {
    summary[d.status] += 1;
    if (d.earlyCheckout) summary.earlyCheckout += 1;
    if (d.lateCheckin) summary.lateCheckin += 1;
    summary.leaveUsedTotal += d.leaveUsed;
  }

  const workingOfficePool = summary.WFO + summary.WFH;
  summary.wfoRate =
    workingOfficePool > 0 ? Math.round((summary.WFO / workingOfficePool) * 100) : 0;

  return summary;
}
