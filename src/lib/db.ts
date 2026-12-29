import { createClient, type Client, type InValue } from "@libsql/client";
import fs from "node:fs";
import path from "path";

export interface DbStatement {
  get<T = Record<string, unknown>>(...params: InValue[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(...params: InValue[]): Promise<T[]>;
  run(...params: InValue[]): Promise<{
    lastInsertRowid: number | bigint | undefined;
    changes: number;
  }>;
}

export interface DbAdapter {
  prepare(sql: string): DbStatement;
  exec(sql: string): Promise<void>;
  batch(statements: Array<{ sql: string; args?: InValue[] }>): Promise<void>;
}

let clientInstance: Client | null = null;
let adapterInstance: DbAdapter | null = null;
let initPromise: Promise<DbAdapter> | null = null;

function getClient(): Client {
  if (clientInstance) return clientInstance;

  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const tursoToken = process.env.TURSO_AUTH_TOKEN?.trim();

  if (tursoUrl) {
    clientInstance = createClient({
      url: tursoUrl,
      authToken: tursoToken,
    });
  } else {
    const dataDir = path.join(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, "assistant.db");
    clientInstance = createClient({
      url: `file:${dbPath}`,
    });
  }

  return clientInstance;
}

function createAdapter(client: Client): DbAdapter {
  return {
    prepare(sql: string): DbStatement {
      return {
        async get<T = Record<string, unknown>>(...params: InValue[]): Promise<T | undefined> {
          const res = await client.execute({ sql, args: params });
          const row = res.rows[0];
          return row ? ({ ...row } as unknown as T) : undefined;
        },
        async all<T = Record<string, unknown>>(...params: InValue[]): Promise<T[]> {
          const res = await client.execute({ sql, args: params });
          return res.rows.map((r) => ({ ...r }) as unknown as T);
        },
        async run(...params: InValue[]) {
          const res = await client.execute({ sql, args: params });
          return {
            lastInsertRowid: res.lastInsertRowid,
            changes: res.rowsAffected,
          };
        },
      };
    },
    async exec(sql: string): Promise<void> {
      await client.executeMultiple(sql);
    },
    async batch(statements: Array<{ sql: string; args?: InValue[] }>): Promise<void> {
      if (statements.length === 0) return;
      const CHUNK_SIZE = 200;
      for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
        const chunk = statements.slice(i, i + CHUNK_SIZE);
        await client.batch(
          chunk.map((s) => ({ sql: s.sql, args: s.args ?? [] })),
          "write"
        );
      }
    },
  };
}

async function hasColumn(
  db: DbAdapter,
  table: string,
  column: string
): Promise<boolean> {
  const cols = await db
    .prepare(`PRAGMA table_info(${table})`)
    .all<{ name: string }>();
  return cols.some((c) => c.name === column);
}

async function ensureColumn(
  db: DbAdapter,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  if (!(await hasColumn(db, table, column))) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

async function initializeSchema(db: DbAdapter): Promise<void> {
  if (!process.env.TURSO_DATABASE_URL?.trim()) {
    await db.exec("PRAGMA journal_mode = WAL;");
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS calendar_entries (
      user_id TEXT NOT NULL DEFAULT 'legacy',
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      credit_override REAL,
      early_checkout INTEGER NOT NULL DEFAULT 0,
      late_checkin INTEGER NOT NULL DEFAULT 0,
      check_in TEXT NOT NULL DEFAULT '',
      check_out TEXT NOT NULL DEFAULT '',
      comp_off_source_date TEXT NOT NULL DEFAULT '',
      google_event_id TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, date)
    );

    CREATE TABLE IF NOT EXISTS calendar_settings (
      user_id TEXT NOT NULL DEFAULT 'legacy',
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    );

    CREATE TABLE IF NOT EXISTS payment_cycle_overrides (
      user_id TEXT NOT NULL DEFAULT 'legacy',
      cycle_key TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, cycle_key)
    );

    CREATE TABLE IF NOT EXISTS daily_worklog_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL DEFAULT 'legacy',
      date TEXT NOT NULL,
      task TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Todo',
      ticket TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL DEFAULT '',
      minutes INTEGER NOT NULL DEFAULT 0,
      promoted_worklog_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_daily_worklog_date
      ON daily_worklog_entries(date);

    CREATE TABLE IF NOT EXISTS worklog_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL DEFAULT 'legacy',
      date TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'Ticket',
      partner TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      minutes INTEGER NOT NULL DEFAULT 0,
      link TEXT NOT NULL DEFAULT '',
      jira_worklog_id TEXT DEFAULT NULL,
      jira_synced_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_worklog_date
      ON worklog_entries(date);
    CREATE INDEX IF NOT EXISTS idx_worklog_link
      ON worklog_entries(link);

    CREATE TABLE IF NOT EXISTS jira_settings (
      user_id TEXT NOT NULL DEFAULT 'legacy',
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    );

    CREATE TABLE IF NOT EXISTS jira_tickets_cache (
      user_id TEXT NOT NULL DEFAULT 'legacy',
      ticket_key TEXT NOT NULL,
      summary TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT '',
      issue_type TEXT NOT NULL DEFAULT '',
      assignee TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      original_estimate TEXT NOT NULL DEFAULT '',
      time_spent TEXT NOT NULL DEFAULT '',
      original_estimate_seconds INTEGER NOT NULL DEFAULT 0,
      time_spent_seconds INTEGER NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, ticket_key)
    );

    CREATE TABLE IF NOT EXISTS jira_worklogs_cache (
      user_id TEXT NOT NULL DEFAULT 'legacy',
      worklog_id TEXT NOT NULL,
      ticket_key TEXT NOT NULL,
      date TEXT NOT NULL,
      minutes INTEGER NOT NULL,
      author_account_id TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, worklog_id)
    );

    CREATE INDEX IF NOT EXISTS idx_jira_worklogs_date
      ON jira_worklogs_cache(date);

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      picture TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_secrets (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS google_calendar_tokens (
      user_id TEXT PRIMARY KEY,
      access_token TEXT NOT NULL DEFAULT '',
      refresh_token TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT '',
      connected_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_notes (
      user_id TEXT NOT NULL,
      note_key TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, note_key)
    );

    CREATE TABLE IF NOT EXISTS recurring_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      task TEXT NOT NULL,
      ticket TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL DEFAULT '',
      minutes INTEGER NOT NULL DEFAULT 0,
      days_of_week TEXT NOT NULL DEFAULT '1,2,3,4,5',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_recurring_user
      ON recurring_tasks(user_id);

    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_activity_user
      ON activity_log(user_id, id DESC);

    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      domain TEXT NOT NULL DEFAULT '',
      settings_json TEXT NOT NULL DEFAULT '{}',
      locked_keys_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      name TEXT NOT NULL,
      settings_json TEXT NOT NULL DEFAULT '{}',
      locked_keys_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_departments_org
      ON departments(org_id);

    CREATE TABLE IF NOT EXISTS org_holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id TEXT NOT NULL,
      dept_id TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      name TEXT NOT NULL,
      is_optional INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_org_holidays_scope
      ON org_holidays(org_id, dept_id, date);

    CREATE TABLE IF NOT EXISTS user_action_overrides (
      user_id TEXT NOT NULL,
      action_key TEXT NOT NULL,
      effect TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, action_key)
    );

    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id TEXT NOT NULL,
      actor_email TEXT NOT NULL DEFAULT '',
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_admin_audit_created
      ON admin_audit_log(id DESC);

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      org_id TEXT NOT NULL DEFAULT '',
      dept_id TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status_type TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      handover_note TEXT NOT NULL DEFAULT '',
      approval_status TEXT NOT NULL DEFAULT 'pending',
      escalation_level INTEGER NOT NULL DEFAULT 1,
      reviewer_id TEXT DEFAULT NULL,
      reviewer_note TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_leave_requests_scope
      ON leave_requests(org_id, dept_id, approval_status);

    CREATE TABLE IF NOT EXISTS delegations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id TEXT NOT NULL DEFAULT '',
      dept_id TEXT NOT NULL DEFAULT '',
      from_user_id TEXT NOT NULL,
      to_user_id TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cycle_locks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id TEXT NOT NULL DEFAULT '',
      dept_id TEXT NOT NULL DEFAULT '',
      cycle_key TEXT NOT NULL,
      locked_by TEXT NOT NULL,
      locked_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_cycle_locks_scope
      ON cycle_locks(org_id, dept_id, cycle_key);

    CREATE TABLE IF NOT EXISTS invite_codes (
      code TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      dept_id TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'member',
      created_by TEXT NOT NULL,
      max_uses INTEGER NOT NULL DEFAULT 0,
      uses INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhooks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id TEXT NOT NULL,
      url TEXT NOT NULL,
      secret TEXT NOT NULL DEFAULT '',
      events_json TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_bundles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS org_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id TEXT NOT NULL,
      dept_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      content_md TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_leave_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id TEXT NOT NULL,
      name TEXT NOT NULL,
      annual_quota REAL NOT NULL DEFAULT 0,
      carry_forward_cap REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS allowance_rules (
      org_id TEXT PRIMARY KEY,
      wfo_daily_rate REAL NOT NULL DEFAULT 0,
      wfh_monthly_stipend REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'INR',
      updated_at TEXT NOT NULL
    );
  `);

  // Backward-compatible column checks for pre-existing local SQLite databases
  await ensureColumn(db, "calendar_entries", "early_checkout", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "calendar_entries", "late_checkin", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "calendar_entries", "check_in", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "calendar_entries", "check_out", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "calendar_entries", "comp_off_source_date", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "calendar_entries", "google_event_id", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "daily_worklog_entries", "minutes", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "daily_worklog_entries", "user_id", "TEXT NOT NULL DEFAULT 'legacy'");
  await ensureColumn(db, "worklog_entries", "jira_worklog_id", "TEXT DEFAULT NULL");
  await ensureColumn(db, "worklog_entries", "jira_synced_at", "TEXT DEFAULT NULL");
  await ensureColumn(db, "worklog_entries", "user_id", "TEXT NOT NULL DEFAULT 'legacy'");
  await ensureColumn(db, "jira_tickets_cache", "original_estimate", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "jira_tickets_cache", "time_spent", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "jira_tickets_cache", "original_estimate_seconds", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "jira_tickets_cache", "time_spent_seconds", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "jira_tickets_cache", "start_date", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "jira_tickets_cache", "due_date", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "users", "org_id", "TEXT DEFAULT NULL");
  await ensureColumn(db, "users", "dept_id", "TEXT DEFAULT NULL");
  await ensureColumn(db, "users", "role", "TEXT NOT NULL DEFAULT 'member'");
  await ensureColumn(db, "users", "onboarding_completed", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "users", "policy_ack_at", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "users", "employment_type", "TEXT NOT NULL DEFAULT 'full_time'");
  await ensureColumn(db, "users", "offboarded", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "organizations", "logo_url", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "organizations", "brand_color", "TEXT NOT NULL DEFAULT ''");

  // Grandfather pre-existing users who already saved calendar_settings
  await db.exec(
    "UPDATE users SET onboarding_completed = 1 WHERE onboarding_completed = 0 AND id IN (SELECT user_id FROM calendar_settings WHERE key = 'config');"
  );

  await db.exec(
    "CREATE INDEX IF NOT EXISTS idx_daily_worklog_user_date ON daily_worklog_entries(user_id, date);"
  );
  await db.exec(
    "CREATE INDEX IF NOT EXISTS idx_worklog_user_date ON worklog_entries(user_id, date);"
  );
  await db.exec(
    "CREATE INDEX IF NOT EXISTS idx_jira_worklogs_user_date ON jira_worklogs_cache(user_id, date);"
  );
}

export async function getDb(): Promise<DbAdapter> {
  if (adapterInstance) return adapterInstance;
  if (!initPromise) {
    initPromise = (async () => {
      const client = getClient();
      const adapter = createAdapter(client);
      await initializeSchema(adapter);
      adapterInstance = adapter;
      return adapter;
    })();
  }
  return initPromise;
}
