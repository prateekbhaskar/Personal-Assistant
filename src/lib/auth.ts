import crypto from "crypto";
import { cookies } from "next/headers";
import { getDb } from "./db";
import { isAdminEmail } from "./org";

export const SESSION_COOKIE_NAME = "pa_session";
export const OAUTH_STATE_COOKIE_NAME = "pa_oauth_state";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export interface SessionUser {
  userId: string;
  email: string;
  name: string;
  picture: string;
}

async function getAuthSecret(): Promise<string> {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim().length >= 16) {
    return process.env.AUTH_SECRET.trim();
  }
  const db = await getDb();
  const row = await db
    .prepare("SELECT value FROM app_secrets WHERE key = 'auth_secret'")
    .get<{ value: string }>();
  if (row?.value) return row.value;
  const generated = crypto.randomBytes(32).toString("hex");
  await db
    .prepare(
      "INSERT OR IGNORE INTO app_secrets (key, value) VALUES ('auth_secret', ?)"
    )
    .run(generated);
  return generated;
}

async function signPayload(encodedPayload: string): Promise<string> {
  const secret = await getAuthSecret();
  return crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
}

export async function createSessionToken(user: SessionUser): Promise<string> {
  const payload = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = await signPayload(encoded);
  return `${encoded}.${sig}`;
}

export async function verifySessionToken(
  token: string | undefined
): Promise<SessionUser | null> {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".", 2);
  if (!encoded || !sig) return null;
  const expected = await signPayload(encoded);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionUser & { exp?: number };
    if (!parsed.userId || !parsed.email) return null;
    if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      userId: parsed.userId,
      email: parsed.email,
      name: parsed.name || parsed.email,
      picture: parsed.picture || "",
    };
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function isGoogleAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export async function upsertGoogleUserAndMigrateLegacy(
  user: SessionUser
): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  const existingAdmin = await db
    .prepare("SELECT 1 AS ok FROM users WHERE role = 'super_admin' LIMIT 1")
    .get<{ ok?: number }>();
  const shouldBeSuperAdmin = isAdminEmail(user.email) || !existingAdmin?.ok;

  await db
    .prepare(
      `
    INSERT INTO users (id, email, name, picture, role, created_at, last_login_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      email = excluded.email,
      name = excluded.name,
      picture = excluded.picture,
      last_login_at = excluded.last_login_at
  `
    )
    .run(
      user.userId,
      user.email,
      user.name,
      user.picture,
      shouldBeSuperAdmin ? "super_admin" : "member",
      now,
      now
    );

  if (isAdminEmail(user.email)) {
    await db
      .prepare("UPDATE users SET role = 'super_admin' WHERE id = ?")
      .run(user.userId);
  }

  // Claim any pre-auth 'legacy' data for the first user who logs in
  const tables = [
    "calendar_entries",
    "calendar_settings",
    "payment_cycle_overrides",
    "daily_worklog_entries",
    "worklog_entries",
    "jira_settings",
    "jira_tickets_cache",
    "jira_worklogs_cache",
  ];
  let hasLegacy = false;
  for (const t of tables) {
    const r = await db
      .prepare(`SELECT 1 AS ok FROM ${t} WHERE user_id = 'legacy' LIMIT 1`)
      .get<{ ok?: number }>();
    if (r?.ok) {
      hasLegacy = true;
      break;
    }
  }

  if (hasLegacy) {
    const stmts: Array<{ sql: string; args: string[] }> = [];
    for (const t of tables) {
      stmts.push({
        sql: `UPDATE OR IGNORE ${t} SET user_id = ? WHERE user_id = 'legacy'`,
        args: [user.userId],
      });
      stmts.push({
        sql: `DELETE FROM ${t} WHERE user_id = 'legacy'`,
        args: [],
      });
    }
    await db.batch(stmts);
  }
}
