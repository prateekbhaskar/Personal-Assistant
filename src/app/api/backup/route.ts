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

const BACKUP_SECTIONS = [
  "dailyWorklogs",
  "worklogs",
  "calendar",
  "recurringTasks",
  "notes",
  "settings",
] as const;

export type BackupSectionId = (typeof BACKUP_SECTIONS)[number];

function parseSections(raw: string | null | string[]): BackupSectionId[] {
  if (!raw) return [...BACKUP_SECTIONS];
  const list = Array.isArray(raw)
    ? raw
    : raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  const valid = list.filter((s): s is BackupSectionId =>
    (BACKUP_SECTIONS as readonly string[]).includes(s)
  );
  return valid.length > 0 ? Array.from(new Set(valid)) : [...BACKUP_SECTIONS];
}

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();

  if (request.nextUrl.searchParams.get("summary") === "1") {
    const [
      dailyRow,
      worklogRow,
      calendarRow,
      overrideRow,
      recurringRow,
      notesRow,
      calSettingsRow,
      jiraSettingsRow,
    ] = await Promise.all([
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM daily_worklog_entries WHERE user_id = ?"
        )
        .get<{ cnt: number }>(user.userId),
      db
        .prepare("SELECT COUNT(*) as cnt FROM worklog_entries WHERE user_id = ?")
        .get<{ cnt: number }>(user.userId),
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM calendar_entries WHERE user_id = ?"
        )
        .get<{ cnt: number }>(user.userId),
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM payment_cycle_overrides WHERE user_id = ?"
        )
        .get<{ cnt: number }>(user.userId),
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM recurring_tasks WHERE user_id = ?"
        )
        .get<{ cnt: number }>(user.userId),
      db
        .prepare("SELECT COUNT(*) as cnt FROM user_notes WHERE user_id = ?")
        .get<{ cnt: number }>(user.userId),
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM calendar_settings WHERE user_id = ?"
        )
        .get<{ cnt: number }>(user.userId),
      db
        .prepare("SELECT COUNT(*) as cnt FROM jira_settings WHERE user_id = ?")
        .get<{ cnt: number }>(user.userId),
    ]);

    return NextResponse.json({
      counts: {
        dailyWorklogs: Number(dailyRow?.cnt ?? 0),
        worklogs: Number(worklogRow?.cnt ?? 0),
        calendar: Number(calendarRow?.cnt ?? 0),
        cycleOverrides: Number(overrideRow?.cnt ?? 0),
        recurringTasks: Number(recurringRow?.cnt ?? 0),
        notes: Number(notesRow?.cnt ?? 0),
        settings:
          Number(calSettingsRow?.cnt ?? 0) + Number(jiraSettingsRow?.cnt ?? 0),
      },
    });
  }

  const sectionsParam = request.nextUrl.searchParams.get("sections");
  const selected = new Set(parseSections(sectionsParam));

  const payload: Record<string, unknown> = {
    version: 3,
    exportedAt: new Date().toISOString(),
    sections: Array.from(selected),
  };

  if (selected.has("settings")) {
    const [settings, jiraSettings] = await Promise.all([
      getCalendarSettings(user.userId),
      db
        .prepare(
          "SELECT key, value FROM jira_settings WHERE user_id = ? ORDER BY key ASC"
        )
        .all<{ key: string; value: string }>(user.userId),
    ]);
    payload.settings = settings;
    payload.jiraSettings = jiraSettings;
  }

  if (selected.has("calendar")) {
    const [entries, overridesMap] = await Promise.all([
      getPersistedEntries(user.userId),
      getCycleOverrides(user.userId),
    ]);
    payload.entries = entries;
    payload.cycleOverrides = Array.from(overridesMap.values());
  }

  if (selected.has("worklogs")) {
    payload.worklogs = await db
      .prepare(
        "SELECT id, date, type, partner, remarks, minutes, link, jira_worklog_id, jira_synced_at, created_at, updated_at FROM worklog_entries WHERE user_id = ? ORDER BY date ASC, id ASC"
      )
      .all(user.userId);
  }

  if (selected.has("dailyWorklogs")) {
    payload.dailyWorklogs = await db
      .prepare(
        "SELECT id, date, task, status, ticket, comment, minutes, promoted_worklog_id, created_at, updated_at FROM daily_worklog_entries WHERE user_id = ? ORDER BY date ASC, id ASC"
      )
      .all(user.userId);
  }

  if (selected.has("recurringTasks")) {
    payload.recurringTasks = await db
      .prepare(
        "SELECT id, task, ticket, comment, minutes, days_of_week, created_at FROM recurring_tasks WHERE user_id = ? ORDER BY id ASC"
      )
      .all(user.userId);
  }

  if (selected.has("notes")) {
    payload.notes = await db
      .prepare(
        "SELECT note_key, content, updated_at FROM user_notes WHERE user_id = ? ORDER BY note_key ASC"
      )
      .all(user.userId);
  }

  const label =
    selected.size === BACKUP_SECTIONS.length
      ? "full-backup"
      : Array.from(selected).join("-");

  await logActivity(
    user.userId,
    "backup",
    `Exported backup (${Array.from(selected).join(", ")})`
  );

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="personal-assistant-${label}-${new Date()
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
      sections?: BackupSectionId[];
      settings?: Partial<CalendarSettings>;
      jiraSettings?: Array<{ key: string; value: string }>;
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
      recurringTasks?: Array<{
        task: string;
        ticket?: string;
        comment?: string;
        minutes?: number;
        days_of_week?: string;
        created_at?: string;
      }>;
      notes?: Array<{
        note_key: string;
        content?: string;
        updated_at?: string;
      }>;
    };

    const selected = new Set(
      body.sections && Array.isArray(body.sections)
        ? parseSections(body.sections)
        : BACKUP_SECTIONS
    );

    const db = await getDb();
    const now = new Date().toISOString();

    let settingsRestored = false;
    if (
      selected.has("settings") &&
      (body.settings !== undefined || body.jiraSettings !== undefined)
    ) {
      if (body.settings && typeof body.settings === "object") {
        await db
          .prepare("DELETE FROM calendar_settings WHERE user_id = ?")
          .run(user.userId);
        await saveCalendarSettings(user.userId, body.settings);
        settingsRestored = true;
      }
      if (Array.isArray(body.jiraSettings)) {
        await db
          .prepare("DELETE FROM jira_settings WHERE user_id = ?")
          .run(user.userId);
        for (const row of body.jiraSettings) {
          if (
            row &&
            typeof row.key === "string" &&
            typeof row.value === "string"
          ) {
            await db
              .prepare(
                "INSERT INTO jira_settings (user_id, key, value) VALUES (?, ?, ?)"
              )
              .run(user.userId, row.key, row.value);
          }
        }
        settingsRestored = true;
      }
    }

    let entriesCount = 0;
    let overridesCount = 0;
    if (
      selected.has("calendar") &&
      (Array.isArray(body.entries) || Array.isArray(body.cycleOverrides))
    ) {
      await db
        .prepare("DELETE FROM calendar_entries WHERE user_id = ?")
        .run(user.userId);
      await db
        .prepare("DELETE FROM payment_cycle_overrides WHERE user_id = ?")
        .run(user.userId);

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
    }

    const worklogIdMap = new Map<number, number>();
    let worklogsCount = 0;
    const worklogsReplaced =
      selected.has("worklogs") && Array.isArray(body.worklogs);

    if (worklogsReplaced) {
      await db
        .prepare("DELETE FROM worklog_entries WHERE user_id = ?")
        .run(user.userId);
      if (!selected.has("dailyWorklogs")) {
        await db
          .prepare(
            "UPDATE daily_worklog_entries SET promoted_worklog_id = NULL WHERE user_id = ?"
          )
          .run(user.userId);
      }

      const insWl = db.prepare(`
        INSERT INTO worklog_entries
          (user_id, date, type, partner, remarks, minutes, link, jira_worklog_id, jira_synced_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const w of body.worklogs!) {
        if (
          !w ||
          typeof w.date !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(w.date)
        ) {
          continue;
        }
        const res = await insWl.run(
          user.userId,
          w.date,
          (w.type || "Ticket").trim(),
          (w.partner || "").trim(),
          (w.remarks || "").trim(),
          Number(w.minutes) || 0,
          (w.link || "").trim(),
          w.jira_worklog_id ?? null,
          w.jira_synced_at ?? null,
          w.created_at || now,
          w.updated_at || now
        );
        const newId = Number(res.lastInsertRowid);
        if (typeof w.id === "number") worklogIdMap.set(w.id, newId);
        worklogsCount++;
      }
    }

    let dailyWorklogsCount = 0;
    if (selected.has("dailyWorklogs") && Array.isArray(body.dailyWorklogs)) {
      await db
        .prepare("DELETE FROM daily_worklog_entries WHERE user_id = ?")
        .run(user.userId);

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
        const mappedPromoted =
          worklogsReplaced && typeof d.promoted_worklog_id === "number"
            ? worklogIdMap.get(d.promoted_worklog_id) ?? null
            : null;

        stmts.push({
          sql: insDailySql,
          args: [
            user.userId,
            d.date,
            d.task.trim(),
            d.status || "Todo",
            (d.ticket || "").trim(),
            (d.comment || "").trim(),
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

    let recurringTasksCount = 0;
    if (selected.has("recurringTasks") && Array.isArray(body.recurringTasks)) {
      await db
        .prepare("DELETE FROM recurring_tasks WHERE user_id = ?")
        .run(user.userId);

      const stmts: Array<{
        sql: string;
        args: (string | number | null)[];
      }> = [];
      const insRecSql = `
        INSERT INTO recurring_tasks
          (user_id, task, ticket, comment, minutes, days_of_week, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `;

      for (const r of body.recurringTasks) {
        if (!r || typeof r.task !== "string" || !r.task.trim()) continue;
        stmts.push({
          sql: insRecSql,
          args: [
            user.userId,
            r.task.trim(),
            (r.ticket || "").trim(),
            (r.comment || "").trim(),
            Number(r.minutes) || 0,
            r.days_of_week || "1,2,3,4,5",
            r.created_at || now,
          ],
        });
      }

      if (stmts.length > 0) {
        await db.batch(stmts);
        recurringTasksCount = stmts.length;
      }
    }

    let notesCount = 0;
    if (selected.has("notes") && Array.isArray(body.notes)) {
      await db
        .prepare("DELETE FROM user_notes WHERE user_id = ?")
        .run(user.userId);

      const stmts: Array<{
        sql: string;
        args: (string | number | null)[];
      }> = [];
      const insNoteSql = `
        INSERT INTO user_notes (user_id, note_key, content, updated_at)
        VALUES (?, ?, ?, ?)
      `;

      for (const n of body.notes) {
        if (!n || typeof n.note_key !== "string" || !n.note_key.trim()) {
          continue;
        }
        stmts.push({
          sql: insNoteSql,
          args: [
            user.userId,
            n.note_key.trim(),
            typeof n.content === "string" ? n.content : "",
            n.updated_at || now,
          ],
        });
      }

      if (stmts.length > 0) {
        await db.batch(stmts);
        notesCount = stmts.length;
      }
    }

    await logActivity(
      user.userId,
      "backup",
      `Restored backup (replaced: ${entriesCount} days, ${worklogsCount} worklogs, ${dailyWorklogsCount} daily tasks, ${recurringTasksCount} recurring, ${notesCount} notes${settingsRestored ? ", settings" : ""})`
    );

    return NextResponse.json({
      ok: true,
      entriesCount,
      overridesCount,
      worklogsCount,
      dailyWorklogsCount,
      recurringTasksCount,
      notesCount,
      settingsRestored,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to restore backup";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as {
      sections?: BackupSectionId[];
    };

    if (!Array.isArray(body.sections) || body.sections.length === 0) {
      return NextResponse.json(
        { error: "Select at least one section to delete" },
        { status: 400 }
      );
    }

    const selected = new Set(parseSections(body.sections));
    const db = await getDb();
    const deleted: Record<string, number> = {};

    if (selected.has("dailyWorklogs")) {
      const res = await db
        .prepare("DELETE FROM daily_worklog_entries WHERE user_id = ?")
        .run(user.userId);
      deleted.dailyWorklogs = Number(res.changes ?? 0);
    }

    if (selected.has("worklogs")) {
      const res = await db
        .prepare("DELETE FROM worklog_entries WHERE user_id = ?")
        .run(user.userId);
      deleted.worklogs = Number(res.changes ?? 0);
      if (!selected.has("dailyWorklogs")) {
        await db
          .prepare(
            "UPDATE daily_worklog_entries SET promoted_worklog_id = NULL WHERE user_id = ?"
          )
          .run(user.userId);
      }
    }

    if (selected.has("calendar")) {
      const resEntries = await db
        .prepare("DELETE FROM calendar_entries WHERE user_id = ?")
        .run(user.userId);
      const resOverrides = await db
        .prepare("DELETE FROM payment_cycle_overrides WHERE user_id = ?")
        .run(user.userId);
      deleted.calendar =
        Number(resEntries.changes ?? 0) + Number(resOverrides.changes ?? 0);
    }

    if (selected.has("recurringTasks")) {
      const res = await db
        .prepare("DELETE FROM recurring_tasks WHERE user_id = ?")
        .run(user.userId);
      deleted.recurringTasks = Number(res.changes ?? 0);
    }

    if (selected.has("notes")) {
      const res = await db
        .prepare("DELETE FROM user_notes WHERE user_id = ?")
        .run(user.userId);
      deleted.notes = Number(res.changes ?? 0);
    }

    if (selected.has("settings")) {
      const resCal = await db
        .prepare("DELETE FROM calendar_settings WHERE user_id = ?")
        .run(user.userId);
      const resJira = await db
        .prepare("DELETE FROM jira_settings WHERE user_id = ?")
        .run(user.userId);
      deleted.settings =
        Number(resCal.changes ?? 0) + Number(resJira.changes ?? 0);
    }

    await logActivity(
      user.userId,
      "backup",
      `Cleared sections: ${Array.from(selected).join(", ")}`
    );

    return NextResponse.json({
      ok: true,
      deleted,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to clear selected data";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
