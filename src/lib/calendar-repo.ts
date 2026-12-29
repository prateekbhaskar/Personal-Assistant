import { getDb } from "./db";
import { getOrgDeptRuleBundle, getUserAccessContext } from "./org";
import {
  addDays,
  buildCalendarTimeline,
  CalendarEntryRow,
  CalendarSettings,
  CalendarStatus,
  ComputedCalendarDay,
  CycleOverlapWarning,
  DEFAULT_SETTINGS,
  detectCycleOverlaps,
  diffDays,
  formatIsoDate,
  getEffectivePaymentCycleRange,
  getMonthDateRange,
  getPaymentCycleKey,
  MonthMode,
  parseIsoDate,
  PaymentCycleOverride,
} from "./calendar";

export async function getCalendarSettings(
  userId: string
): Promise<CalendarSettings> {
  const db = await getDb();
  const row = await db
    .prepare(
      "SELECT value FROM calendar_settings WHERE user_id = ? AND key = 'config'"
    )
    .get<{ value: string }>(userId);

  const userRow = await db
    .prepare("SELECT org_id, dept_id FROM users WHERE id = ?")
    .get<{ org_id: string | null; dept_id: string | null }>(userId);

  const bundle =
    userRow?.org_id || userRow?.dept_id
      ? await getOrgDeptRuleBundle(userRow.org_id, userRow.dept_id)
      : {
          mergedOrgDeptSettings: {} as Partial<CalendarSettings>,
          lockedKeys: [] as string[],
        };

  let personal: Partial<CalendarSettings> = {};
  if (row) {
    try {
      personal = JSON.parse(row.value) as Partial<CalendarSettings>;
    } catch {
      personal = {};
    }
  }

  const base: CalendarSettings = {
    ...DEFAULT_SETTINGS,
    ...bundle.mergedOrgDeptSettings,
    ...personal,
    requiredHoursByStatus: {
      ...DEFAULT_SETTINGS.requiredHoursByStatus,
      ...(bundle.mergedOrgDeptSettings.requiredHoursByStatus ?? {}),
      ...(personal.requiredHoursByStatus ?? {}),
    },
  };

  // Enforce locked Org/Dept keys over personal settings
  for (const k of bundle.lockedKeys) {
    if (k in bundle.mergedOrgDeptSettings) {
      const key = k as keyof CalendarSettings;
      const val = bundle.mergedOrgDeptSettings[key];
      if (val !== undefined) {
        (base as unknown as Record<string, unknown>)[key] = val;
      }
    }
  }
  return base;
}

export async function saveCalendarSettings(
  userId: string,
  partial: Partial<CalendarSettings>
): Promise<CalendarSettings> {
  const current = await getCalendarSettings(userId);
  const access = await getUserAccessContext(userId);
  const sanitized = { ...partial };
  for (const lockedKey of access.lockedKeys) {
    delete (sanitized as Record<string, unknown>)[lockedKey];
  }
  const next: CalendarSettings = { ...current, ...sanitized };
  const db = await getDb();
  await db
    .prepare(
      `
    INSERT INTO calendar_settings (user_id, key, value)
    VALUES (?, 'config', ?)
    ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value
  `
    )
    .run(userId, JSON.stringify(next));
  return getCalendarSettings(userId);
}

export async function getPersistedEntries(
  userId: string
): Promise<CalendarEntryRow[]> {
  const db = await getDb();
  return db
    .prepare(
      "SELECT date, status, note, credit_override, early_checkout, late_checkin, check_in, check_out, comp_off_source_date, updated_at FROM calendar_entries WHERE user_id = ? ORDER BY date ASC"
    )
    .all<CalendarEntryRow>(userId);
}

export async function getCycleOverrides(
  userId: string
): Promise<Map<string, PaymentCycleOverride>> {
  const db = await getDb();
  const rows = await db
    .prepare(
      "SELECT cycle_key, start_date, end_date FROM payment_cycle_overrides WHERE user_id = ?"
    )
    .all<{ cycle_key: string; start_date: string; end_date: string }>(userId);
  const map = new Map<string, PaymentCycleOverride>();
  for (const r of rows) {
    map.set(r.cycle_key, {
      cycleKey: r.cycle_key,
      startDate: r.start_date,
      endDate: r.end_date,
    });
  }
  return map;
}

export async function saveCycleOverride(params: {
  userId: string;
  cycleKey: string;
  startDate: string;
  endDate: string;
  force?: boolean;
}): Promise<{ ok: boolean; overlaps: CycleOverlapWarning[] }> {
  const settings = await getCalendarSettings(params.userId);
  const overrides = await getCycleOverrides(params.userId);
  const overlaps = detectCycleOverlaps(
    params.cycleKey,
    params.startDate,
    params.endDate,
    settings.paymentCycleStartDay,
    overrides
  );

  if (overlaps.length > 0 && !params.force) {
    return { ok: false, overlaps };
  }

  const db = await getDb();
  await db
    .prepare(
      `
    INSERT INTO payment_cycle_overrides (user_id, cycle_key, start_date, end_date, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, cycle_key) DO UPDATE SET
      start_date = excluded.start_date,
      end_date = excluded.end_date,
      updated_at = excluded.updated_at
  `
    )
    .run(
      params.userId,
      params.cycleKey,
      params.startDate,
      params.endDate,
      new Date().toISOString()
    );

  return { ok: true, overlaps };
}

export async function deleteCycleOverride(userId: string, cycleKey: string) {
  const db = await getDb();
  await db
    .prepare(
      "DELETE FROM payment_cycle_overrides WHERE user_id = ? AND cycle_key = ?"
    )
    .run(userId, cycleKey);
}

export async function getComputedTimeline(
  userId: string,
  options?: {
    month?: string;
    mode?: MonthMode;
    startMonth?: string;
    endMonth?: string;
    plannerMonth?: string;
    plannerEndMonth?: string;
  }
): Promise<{
  settings: CalendarSettings;
  days: ComputedCalendarDay[];
  activeRange: { startDate: string; endDate: string };
  activeCycleOverridden: boolean;
  activeCycleOverlaps: CycleOverlapWarning[];
}> {
  const [settings, rows, overrides] = await Promise.all([
    getCalendarSettings(userId),
    getPersistedEntries(userId),
    getCycleOverrides(userId),
  ]);
  const todayIso = formatIsoDate(new Date());
  const activeMonth = options?.month || todayIso.slice(0, 7);
  const mode: MonthMode = options?.mode || "calendar";

  let activeRange: { startDate: string; endDate: string };
  let activeCycleOverridden = false;
  let activeCycleOverlaps: CycleOverlapWarning[] = [];

  if (mode === "cycle") {
    const eff = getEffectivePaymentCycleRange(
      activeMonth,
      settings.paymentCycleStartDay,
      overrides
    );
    activeRange = { startDate: eff.startDate, endDate: eff.endDate };
    activeCycleOverridden = eff.isOverridden;
    activeCycleOverlaps = detectCycleOverlaps(
      activeMonth,
      eff.startDate,
      eff.endDate,
      settings.paymentCycleStartDay,
      overrides
    );
  } else {
    activeRange = getMonthDateRange(activeMonth);
  }

  let rangeStart = activeRange.startDate < todayIso ? activeRange.startDate : todayIso;
  let rangeEnd = activeRange.endDate > todayIso ? activeRange.endDate : todayIso;

  if (options?.startMonth) {
    const sRange =
      mode === "cycle"
        ? getEffectivePaymentCycleRange(
            options.startMonth,
            settings.paymentCycleStartDay,
            overrides
          )
        : getMonthDateRange(options.startMonth);
    if (sRange.startDate < rangeStart) rangeStart = sRange.startDate;
  }

  if (options?.endMonth) {
    const eRange =
      mode === "cycle"
        ? getEffectivePaymentCycleRange(
            options.endMonth,
            settings.paymentCycleStartDay,
            overrides
          )
        : getMonthDateRange(options.endMonth);
    if (eRange.endDate > rangeEnd) rangeEnd = eRange.endDate;
  }

  if (options?.plannerMonth) {
    const pRange = getMonthDateRange(options.plannerMonth);
    if (pRange.startDate < rangeStart) rangeStart = pRange.startDate;
    if (pRange.endDate > rangeEnd) rangeEnd = pRange.endDate;
  }

  if (options?.plannerEndMonth) {
    const pEndRange = getMonthDateRange(options.plannerEndMonth);
    if (pEndRange.endDate > rangeEnd) rangeEnd = pEndRange.endDate;
  }

  const db = await getDb();
  const userScope = await db
    .prepare("SELECT org_id, dept_id FROM users WHERE id = ?")
    .get<{ org_id: string | null; dept_id: string | null }>(userId);

  let effectiveRows = rows;
  if (userScope?.org_id) {
    const orgHolidays = await db
      .prepare(
        `SELECT date, name FROM org_holidays
         WHERE org_id = ? AND (dept_id = '' OR dept_id = ?) AND is_optional = 0`
      )
      .all<{ date: string; name: string }>(
        userScope.org_id,
        userScope.dept_id ?? ""
      );

    if (orgHolidays.length > 0) {
      const existingDates = new Set(rows.map((r) => r.date));
      const extras: CalendarEntryRow[] = [];
      for (const h of orgHolidays) {
        if (!existingDates.has(h.date)) {
          existingDates.add(h.date);
          extras.push({
            date: h.date,
            status: "Holiday",
            note: h.name,
            early_checkout: 0,
            late_checkin: 0,
            credit_override: null,
            check_in: "",
            check_out: "",
            comp_off_source_date: "",
            updated_at: "",
          });
        }
      }
      if (extras.length > 0) {
        effectiveRows = [...rows, ...extras];
      }
    }
  }

  const days = buildCalendarTimeline(
    effectiveRows,
    settings,
    rangeStart,
    rangeEnd,
    overrides
  );
  return {
    settings,
    days,
    activeRange,
    activeCycleOverridden,
    activeCycleOverlaps,
  };
}

export async function isDateCycleLocked(
  userId: string,
  dateIso: string
): Promise<boolean> {
  const db = await getDb();
  const userScope = await db
    .prepare("SELECT org_id, dept_id FROM users WHERE id = ?")
    .get<{ org_id: string | null; dept_id: string | null }>(userId);
  if (!userScope?.org_id) return false;

  const settings = await getCalendarSettings(userId);
  const cycleKey = getPaymentCycleKey(
    dateIso,
    settings.paymentCycleStartDay
  );
  const lockRow = await db
    .prepare(
      `SELECT 1 AS ok FROM cycle_locks
       WHERE org_id = ? AND (dept_id = '' OR dept_id = ?) AND cycle_key = ? LIMIT 1`
    )
    .get<{ ok?: number }>(
      userScope.org_id,
      userScope.dept_id ?? "",
      cycleKey
    );
  return Boolean(lockRow?.ok);
}

export async function upsertCalendarEntry(params: {
  userId: string;
  date: string;
  status: CalendarStatus;
  note?: string;
  earlyCheckout?: boolean;
  lateCheckin?: boolean;
  creditOverride?: number | null;
  checkIn?: string;
  checkOut?: string;
  compOffSourceDate?: string;
}) {
  const db = await getDb();
  const now = new Date().toISOString();
  const existing = await db
    .prepare(
      "SELECT check_in, check_out, comp_off_source_date FROM calendar_entries WHERE user_id = ? AND date = ?"
    )
    .get<{ check_in: string; check_out: string; comp_off_source_date: string }>(
      params.userId,
      params.date
    );
  const nextCheckIn =
    params.checkIn !== undefined ? params.checkIn : (existing?.check_in ?? "");
  const nextCheckOut =
    params.checkOut !== undefined
      ? params.checkOut
      : (existing?.check_out ?? "");
  const nextCompOffSource =
    params.status !== "CO-"
      ? ""
      : params.compOffSourceDate !== undefined
      ? params.compOffSourceDate
      : (existing?.comp_off_source_date ?? "");

  await db
    .prepare(
      `
    INSERT INTO calendar_entries (user_id, date, status, note, credit_override, early_checkout, late_checkin, check_in, check_out, comp_off_source_date, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, date) DO UPDATE SET
      status = excluded.status,
      note = excluded.note,
      credit_override = excluded.credit_override,
      early_checkout = excluded.early_checkout,
      late_checkin = excluded.late_checkin,
      check_in = excluded.check_in,
      check_out = excluded.check_out,
      comp_off_source_date = excluded.comp_off_source_date,
      updated_at = excluded.updated_at
  `
    )
    .run(
      params.userId,
      params.date,
      params.status,
      params.note ?? "",
      params.creditOverride ?? null,
      params.earlyCheckout ? 1 : 0,
      params.lateCheckin ? 1 : 0,
      nextCheckIn,
      nextCheckOut,
      nextCompOffSource,
      now
    );
}

export async function getGoogleEventId(
  userId: string,
  date: string
): Promise<string> {
  const db = await getDb();
  const row = await db
    .prepare(
      "SELECT google_event_id FROM calendar_entries WHERE user_id = ? AND date = ?"
    )
    .get<{ google_event_id: string }>(userId, date);
  return row?.google_event_id ?? "";
}

export async function setGoogleEventId(
  userId: string,
  date: string,
  googleEventId: string
) {
  const db = await getDb();
  await db
    .prepare(
      "UPDATE calendar_entries SET google_event_id = ? WHERE user_id = ? AND date = ?"
    )
    .run(googleEventId, userId, date);
}

export async function bulkUpsertCalendarRange(params: {
  userId: string;
  startDate: string;
  endDate: string;
  status: CalendarStatus;
  note?: string;
  skipWeekends?: boolean;
}) {
  const total = diffDays(params.startDate, params.endDate);
  if (total < 0 || total > 366) {
    throw new Error("Invalid date range (must be 0 to 366 days)");
  }
  const db = await getDb();
  const now = new Date().toISOString();
  const sql = `
    INSERT INTO calendar_entries (user_id, date, status, note, credit_override, early_checkout, late_checkin, updated_at)
    VALUES (?, ?, ?, ?, NULL, 0, 0, ?)
    ON CONFLICT(user_id, date) DO UPDATE SET
      status = excluded.status,
      note = excluded.note,
      updated_at = excluded.updated_at
  `;

  const stmts: Array<{ sql: string; args: (string | number)[] }> = [];
  for (let i = 0; i <= total; i++) {
    const iso = addDays(params.startDate, i);
    const dow = parseIsoDate(iso).getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    if (params.skipWeekends && isWeekend) {
      continue;
    }
    stmts.push({
      sql,
      args: [params.userId, iso, params.status, params.note ?? "", now],
    });
  }
  await db.batch(stmts);
}

export async function batchUpsertEntries(
  userId: string,
  entries: Array<{
    date: string;
    status: CalendarStatus;
    note?: string;
    earlyCheckout?: boolean;
    lateCheckin?: boolean;
    checkIn?: string;
    checkOut?: string;
    compOffSourceDate?: string;
    creditOverride?: number | null;
  }>
) {
  const db = await getDb();
  const now = new Date().toISOString();
  const sql = `
    INSERT INTO calendar_entries (user_id, date, status, note, credit_override, early_checkout, late_checkin, check_in, check_out, comp_off_source_date, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, date) DO UPDATE SET
      status = excluded.status,
      note = excluded.note,
      credit_override = CASE WHEN excluded.credit_override IS NOT NULL THEN excluded.credit_override ELSE calendar_entries.credit_override END,
      early_checkout = excluded.early_checkout,
      late_checkin = excluded.late_checkin,
      check_in = CASE WHEN excluded.check_in != '' THEN excluded.check_in ELSE calendar_entries.check_in END,
      check_out = CASE WHEN excluded.check_out != '' THEN excluded.check_out ELSE calendar_entries.check_out END,
      comp_off_source_date = CASE WHEN excluded.status != 'CO-' THEN '' WHEN excluded.comp_off_source_date != '' THEN excluded.comp_off_source_date ELSE calendar_entries.comp_off_source_date END,
      updated_at = excluded.updated_at
  `;

  await db.batch(
    entries.map((entry) => ({
      sql,
      args: [
        userId,
        entry.date,
        entry.status,
        entry.note ?? "",
        entry.creditOverride !== undefined && entry.creditOverride !== null
          ? entry.creditOverride
          : null,
        entry.earlyCheckout ? 1 : 0,
        entry.lateCheckin ? 1 : 0,
        entry.checkIn ?? "",
        entry.checkOut ?? "",
        entry.status === "CO-" ? (entry.compOffSourceDate ?? "") : "",
        now,
      ],
    }))
  );
}

export async function clearCalendarEntries(
  userId: string,
  range?: { startDate: string; endDate: string }
): Promise<number> {
  const db = await getDb();
  if (range?.startDate && range?.endDate) {
    const res = await db
      .prepare(
        "DELETE FROM calendar_entries WHERE user_id = ? AND date >= ? AND date <= ?"
      )
      .run(userId, range.startDate, range.endDate);
    return res.changes;
  }
  const res = await db
    .prepare("DELETE FROM calendar_entries WHERE user_id = ?")
    .run(userId);
  return res.changes;
}
