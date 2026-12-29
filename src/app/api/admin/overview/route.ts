import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  ACTION_CATALOG,
  getUserAccessContext,
  parseJsonSafe,
  ROLE_DEFAULT_ACTIONS,
} from "@/lib/org";
import type { CalendarSettings } from "@/lib/calendar";

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const access = await getUserAccessContext(user.userId, user.email);
    if (!access.permissions["admin.access"]) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const db = await getDb();

  const usersRaw = await db
    .prepare(
      `SELECT id, email, name, picture, org_id, dept_id, role, onboarding_completed, created_at, last_login_at
       FROM users
       ORDER BY last_login_at DESC`
    )
    .all<{
      id: string;
      email: string;
      name: string;
      picture: string;
      org_id: string | null;
      dept_id: string | null;
      role: string;
      onboarding_completed: number;
      created_at: string;
      last_login_at: string;
    }>();

  // Super Admin sees everyone; Org Admin sees their org (or unassigned); Dept Manager sees their dept
  const visibleUsers = usersRaw.filter((u) => {
    if (access.role === "super_admin") return true;
    if (access.role === "org_admin") {
      return !access.orgId || u.org_id === access.orgId || u.org_id === null;
    }
    if (access.role === "dept_manager") {
      return !access.deptId || u.dept_id === access.deptId;
    }
    return false;
  });

  const overrideRows = await db
    .prepare("SELECT user_id, action_key, effect FROM user_action_overrides")
    .all<{ user_id: string; action_key: string; effect: string }>();
  const overridesByUser = new Map<string, Record<string, "allow" | "revoke">>();
  for (const r of overrideRows) {
    const map = overridesByUser.get(r.user_id) ?? {};
    if (r.effect === "allow" || r.effect === "revoke") {
      map[r.action_key] = r.effect;
    }
    overridesByUser.set(r.user_id, map);
  }

  const orgs = await db
    .prepare("SELECT * FROM organizations ORDER BY name ASC")
    .all<{
      id: string;
      name: string;
      slug: string;
      domain: string;
      settings_json: string;
      locked_keys_json: string;
      created_at: string;
      updated_at: string;
    }>();

  const depts = await db
    .prepare("SELECT * FROM departments ORDER BY name ASC")
    .all<{
      id: string;
      org_id: string;
      name: string;
      settings_json: string;
      locked_keys_json: string;
      created_at: string;
      updated_at: string;
    }>();

  const holidays = await db
    .prepare(
      "SELECT id, org_id, dept_id, date, name, is_optional, created_at FROM org_holidays ORDER BY date ASC"
    )
    .all<{
      id: number;
      org_id: string;
      dept_id: string;
      date: string;
      name: string;
      is_optional: number;
      created_at: string;
    }>();

  const auditLogs = await db
    .prepare(
      "SELECT id, actor_user_id, actor_email, target_type, target_id, action, details, created_at FROM admin_audit_log ORDER BY id DESC LIMIT 80"
    )
    .all<{
      id: number;
      actor_user_id: string;
      actor_email: string;
      target_type: string;
      target_id: string;
      action: string;
      details: string;
      created_at: string;
    }>();

  const gcalCountRow = await db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM google_calendar_tokens WHERE refresh_token != '' OR access_token != ''"
    )
    .get<{ cnt: number }>();
  const jiraCountRow = await db
    .prepare(
      `SELECT COUNT(DISTINCT user_id) AS cnt FROM jira_settings WHERE key = 'config' AND value LIKE '%"apiToken":"%' AND value NOT LIKE '%"apiToken":""%'`
    )
    .get<{ cnt: number }>();

  return NextResponse.json({
    access,
    actionCatalog: ACTION_CATALOG,
    roleDefaults: ROLE_DEFAULT_ACTIONS,
    users: visibleUsers.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      picture: u.picture,
      orgId: u.org_id,
      deptId: u.dept_id,
      role: u.role,
      onboardingCompleted: Boolean(u.onboarding_completed),
      createdAt: u.created_at,
      lastLoginAt: u.last_login_at,
      overrides: overridesByUser.get(u.id) ?? {},
    })),
    organizations: orgs.map((o) => ({
      id: o.id,
      name: o.name,
      slug: o.slug,
      domain: o.domain,
      settings: parseJsonSafe<Partial<CalendarSettings>>(o.settings_json, {}),
      lockedKeys: parseJsonSafe<string[]>(o.locked_keys_json, []),
      createdAt: o.created_at,
      updatedAt: o.updated_at,
    })),
    departments: depts.map((d) => ({
      id: d.id,
      orgId: d.org_id,
      name: d.name,
      settings: parseJsonSafe<Partial<CalendarSettings>>(d.settings_json, {}),
      lockedKeys: parseJsonSafe<string[]>(d.locked_keys_json, []),
      createdAt: d.created_at,
      updatedAt: d.updated_at,
    })),
    holidays: holidays.map((h) => ({
      id: h.id,
      orgId: h.org_id,
      deptId: h.dept_id,
      date: h.date,
      name: h.name,
      isOptional: Boolean(h.is_optional),
    })),
    auditLogs,
    health: {
      totalUsers: usersRaw.length,
      onboardedUsers: usersRaw.filter((u) => u.onboarding_completed).length,
      gcalConnectedUsers: gcalCountRow?.cnt ?? 0,
      jiraConnectedUsers: jiraCountRow?.cnt ?? 0,
      orgCount: orgs.length,
      deptCount: depts.length,
    },
  });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load admin overview";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
