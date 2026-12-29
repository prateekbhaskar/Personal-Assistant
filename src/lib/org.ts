import { CalendarSettings, DEFAULT_SETTINGS } from "./calendar";
import { getDb } from "./db";

export type UserRole = "super_admin" | "org_admin" | "dept_manager" | "member";

export const USER_ROLES: Array<{ value: UserRole; label: string }> = [
  { value: "super_admin", label: "Super Admin" },
  { value: "org_admin", label: "Org Admin" },
  { value: "dept_manager", label: "Dept Manager" },
  { value: "member", label: "Member" },
];

export type ActionKey =
  | "attendance.edit"
  | "attendance.bulk_edit"
  | "attendance.clear"
  | "worklog.create"
  | "worklog.edit"
  | "worklog.delete"
  | "worklog.import_csv"
  | "worklog.export_csv"
  | "jira.push_worklog"
  | "jira.create_issue"
  | "jira.sync"
  | "gcal.sync"
  | "gcal.pull"
  | "backup.export"
  | "backup.restore"
  | "admin.access"
  | "admin.manage_org"
  | "admin.manage_dept"
  | "admin.manage_users"
  | "admin.manage_permissions";

export const ACTION_CATALOG: Array<{
  key: ActionKey;
  label: string;
  category: "Attendance" | "Worklog" | "Jira" | "Google Calendar" | "Backup" | "Admin";
}> = [
  { key: "attendance.edit", label: "Edit Attendance", category: "Attendance" },
  { key: "attendance.bulk_edit", label: "Bulk Edit Range", category: "Attendance" },
  { key: "attendance.clear", label: "Clear Calendar Entries", category: "Attendance" },
  { key: "worklog.create", label: "Create Worklogs", category: "Worklog" },
  { key: "worklog.edit", label: "Edit Worklogs", category: "Worklog" },
  { key: "worklog.delete", label: "Delete Worklogs", category: "Worklog" },
  { key: "worklog.import_csv", label: "Import Worklog CSV", category: "Worklog" },
  { key: "worklog.export_csv", label: "Export Worklog CSV", category: "Worklog" },
  { key: "jira.push_worklog", label: "Push Worklogs to Jira", category: "Jira" },
  { key: "jira.create_issue", label: "Create Jira Issue", category: "Jira" },
  { key: "jira.sync", label: "Sync Jira Tickets", category: "Jira" },
  { key: "gcal.sync", label: "Sync to Google Calendar", category: "Google Calendar" },
  { key: "gcal.pull", label: "Pull from Google Calendar", category: "Google Calendar" },
  { key: "backup.export", label: "Export Workspace Backup", category: "Backup" },
  { key: "backup.restore", label: "Restore Workspace Backup", category: "Backup" },
  { key: "admin.access", label: "Access Admin Dashboard", category: "Admin" },
  { key: "admin.manage_org", label: "Manage Organizations", category: "Admin" },
  { key: "admin.manage_dept", label: "Manage Departments", category: "Admin" },
  { key: "admin.manage_users", label: "Manage Users", category: "Admin" },
  { key: "admin.manage_permissions", label: "Allow / Revoke User Actions", category: "Admin" },
];

const MEMBER_ACTIONS: ActionKey[] = [
  "attendance.edit",
  "attendance.bulk_edit",
  "attendance.clear",
  "worklog.create",
  "worklog.edit",
  "worklog.delete",
  "worklog.import_csv",
  "worklog.export_csv",
  "jira.push_worklog",
  "jira.create_issue",
  "jira.sync",
  "gcal.sync",
  "gcal.pull",
  "backup.export",
  "backup.restore",
];

export const ROLE_DEFAULT_ACTIONS: Record<UserRole, ActionKey[]> = {
  member: MEMBER_ACTIONS,
  dept_manager: [
    ...MEMBER_ACTIONS,
    "admin.access",
    "admin.manage_dept",
    "admin.manage_users",
  ],
  org_admin: [
    ...MEMBER_ACTIONS,
    "admin.access",
    "admin.manage_org",
    "admin.manage_dept",
    "admin.manage_users",
    "admin.manage_permissions",
  ],
  super_admin: ACTION_CATALOG.map((a) => a.key),
};

export const LOCKABLE_SETTING_KEYS: Array<{
  key: keyof CalendarSettings;
  label: string;
}> = [
  { key: "paymentCycleStartDay", label: "Payment Cycle Start Day" },
  { key: "annualCycleStartMonth", label: "Annual Cycle Start Month" },
  { key: "annualCycleUsePayoutCycle", label: "Annual Cycle Uses Payout Cycle" },
  { key: "monthlyLeaveCredit", label: "Monthly Leave Credit" },
  { key: "maxLeaveCarryForward", label: "Max Leave Carry Forward" },
  { key: "includeCompOffInLeaveQuota", label: "Include CO- in Leave Quota" },
  { key: "defaultWeekdayStatus", label: "Default Weekday Status" },
  { key: "wfoTargetPercent", label: "WFO Target %" },
  { key: "allowedWfhPerCycle", label: "Allowed WFH / Cycle" },
  { key: "allowedLeavesPerCycle", label: "Allowed Leaves / Cycle" },
  { key: "allowedEarlyCheckoutPerCycle", label: "Allowed Early Checkout / Cycle" },
  { key: "allowedLateCheckinPerCycle", label: "Allowed Late Check-in / Cycle" },
  { key: "officeHoursLimit", label: "Office Hours Limit" },
  { key: "lateCheckinTime", label: "Late Check-in Time" },
  { key: "earlyCheckoutMinHours", label: "Early Checkout Min Hours" },
  { key: "compOffValidityDays", label: "Comp-Off Validity (Days)" },
  { key: "sprintAnchorDate", label: "Sprint Anchor Date" },
  { key: "sprintAnchorNumber", label: "Sprint Anchor Number" },
  { key: "sprintLengthDays", label: "Sprint Length (Days)" },
  { key: "requiredHoursByStatus", label: "Required Hours by Status" },
];

export interface UserAccessContext {
  userId: string;
  orgId: string | null;
  deptId: string | null;
  orgName: string | null;
  deptName: string | null;
  role: UserRole;
  onboardingCompleted: boolean;
  permissions: Record<ActionKey, boolean>;
  overrides: Record<string, "allow" | "revoke">;
  lockedKeys: string[];
  policyNeedsReview: boolean;
  hasActiveDelegation: boolean;
}

export function parseDomains(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[,\s]+/)
        .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
        .filter(Boolean)
    )
  );
}

export function isAdminEmail(email: string): boolean {
  const raw = process.env.ADMIN_EMAILS || "";
  if (!raw.trim()) return false;
  const set = new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  return set.has(email.trim().toLowerCase());
}

export function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getUserAccessContext(
  userId: string,
  email?: string
): Promise<UserAccessContext> {
  const db = await getDb();
  const userRow = await db
    .prepare(
      `SELECT u.id, u.email, u.org_id, u.dept_id, u.role, u.onboarding_completed, u.policy_ack_at,
              o.name AS org_name, o.locked_keys_json AS org_locked, o.updated_at AS org_updated_at,
              d.name AS dept_name, d.locked_keys_json AS dept_locked, d.updated_at AS dept_updated_at
       FROM users u
       LEFT JOIN organizations o ON o.id = u.org_id
       LEFT JOIN departments d ON d.id = u.dept_id
       WHERE u.id = ?`
    )
    .get<{
      id: string;
      email: string;
      org_id: string | null;
      dept_id: string | null;
      role: string;
      onboarding_completed: number;
      policy_ack_at: string;
      org_name: string | null;
      org_locked: string | null;
      org_updated_at: string | null;
      dept_name: string | null;
      dept_locked: string | null;
      dept_updated_at: string | null;
    }>(userId);

  let role: UserRole = (
    userRow?.role &&
    ["super_admin", "org_admin", "dept_manager", "member"].includes(userRow.role)
      ? userRow.role
      : "member"
  ) as UserRole;

  const userEmail = email || userRow?.email || "";
  if (userEmail && isAdminEmail(userEmail) && role !== "super_admin") {
    role = "super_admin";
    await db
      .prepare("UPDATE users SET role = 'super_admin' WHERE id = ?")
      .run(userId);
  }

  const overrideRows = await db
    .prepare(
      "SELECT action_key, effect FROM user_action_overrides WHERE user_id = ?"
    )
    .all<{ action_key: string; effect: string }>(userId);

  const overrides: Record<string, "allow" | "revoke"> = {};
  for (const r of overrideRows) {
    if (r.effect === "allow" || r.effect === "revoke") {
      overrides[r.action_key] = r.effect;
    }
  }

  const roleSet = new Set<ActionKey>(ROLE_DEFAULT_ACTIONS[role] ?? MEMBER_ACTIONS);
  const permissions = {} as Record<ActionKey, boolean>;
  for (const item of ACTION_CATALOG) {
    const ov = overrides[item.key];
    if (ov === "allow") permissions[item.key] = true;
    else if (ov === "revoke") permissions[item.key] = false;
    else permissions[item.key] = roleSet.has(item.key);
  }

  const orgLocked = parseJsonSafe<string[]>(userRow?.org_locked, []);
  const deptLocked = parseJsonSafe<string[]>(userRow?.dept_locked, []);
  const lockedKeys = Array.from(new Set([...orgLocked, ...deptLocked]));

  const latestPolicyUpdate = [userRow?.org_updated_at ?? "", userRow?.dept_updated_at ?? ""]
    .filter(Boolean)
    .sort()
    .pop() || "";
  const policyAckAt = userRow?.policy_ack_at ?? "";
  const policyNeedsReview = Boolean(
    userRow?.org_id &&
      latestPolicyUpdate &&
      (!policyAckAt || latestPolicyUpdate > policyAckAt)
  );

  const todayIso = new Date().toISOString().slice(0, 10);
  const delRow = await db
    .prepare(
      "SELECT 1 AS ok FROM delegations WHERE to_user_id = ? AND start_date <= ? AND end_date >= ? LIMIT 1"
    )
    .get<{ ok?: number }>(userId, todayIso, todayIso);

  return {
    userId,
    orgId: userRow?.org_id ?? null,
    deptId: userRow?.dept_id ?? null,
    orgName: userRow?.org_name ?? null,
    deptName: userRow?.dept_name ?? null,
    role,
    onboardingCompleted: Boolean(userRow?.onboarding_completed),
    permissions,
    overrides,
    lockedKeys,
    policyNeedsReview,
    hasActiveDelegation: Boolean(delRow?.ok),
  };
}

export async function hasPermission(
  userId: string,
  action: ActionKey
): Promise<boolean> {
  const ctx = await getUserAccessContext(userId);
  return Boolean(ctx.permissions[action]);
}

export async function getOrgDeptRuleBundle(
  orgId: string | null,
  deptId: string | null
): Promise<{
  orgSettings: Partial<CalendarSettings>;
  deptSettings: Partial<CalendarSettings>;
  mergedOrgDeptSettings: Partial<CalendarSettings>;
  lockedKeys: string[];
}> {
  const db = await getDb();
  let orgSettings: Partial<CalendarSettings> = {};
  let deptSettings: Partial<CalendarSettings> = {};
  const locked = new Set<string>();

  if (orgId) {
    const orgRow = await db
      .prepare("SELECT settings_json, locked_keys_json FROM organizations WHERE id = ?")
      .get<{ settings_json: string; locked_keys_json: string }>(orgId);
    if (orgRow) {
      orgSettings = parseJsonSafe<Partial<CalendarSettings>>(orgRow.settings_json, {});
      for (const k of parseJsonSafe<string[]>(orgRow.locked_keys_json, [])) {
        locked.add(k);
      }
    }
  }

  if (deptId) {
    const deptRow = await db
      .prepare("SELECT settings_json, locked_keys_json FROM departments WHERE id = ?")
      .get<{ settings_json: string; locked_keys_json: string }>(deptId);
    if (deptRow) {
      deptSettings = parseJsonSafe<Partial<CalendarSettings>>(deptRow.settings_json, {});
      for (const k of parseJsonSafe<string[]>(deptRow.locked_keys_json, [])) {
        locked.add(k);
      }
    }
  }

  return {
    orgSettings,
    deptSettings,
    mergedOrgDeptSettings: { ...orgSettings, ...deptSettings },
    lockedKeys: Array.from(locked),
  };
}

export interface SettingComparisonRow {
  key: string;
  label: string;
  currentValue: unknown;
  targetValue: unknown;
  locked: boolean;
  changed: boolean;
}

export async function buildSettingsComparison(
  currentSettings: CalendarSettings,
  orgId: string | null,
  deptId: string | null
): Promise<{
  rows: SettingComparisonRow[];
  targetSettings: CalendarSettings;
  lockedKeys: string[];
}> {
  const bundle = await getOrgDeptRuleBundle(orgId, deptId);
  const targetSettings: CalendarSettings = {
    ...DEFAULT_SETTINGS,
    ...bundle.mergedOrgDeptSettings,
    requiredHoursByStatus: {
      ...DEFAULT_SETTINGS.requiredHoursByStatus,
      ...(bundle.mergedOrgDeptSettings.requiredHoursByStatus ?? {}),
    },
  };
  const lockedSet = new Set(bundle.lockedKeys);

  const rows: SettingComparisonRow[] = LOCKABLE_SETTING_KEYS.map(({ key, label }) => {
    const curVal = currentSettings[key];
    const tgtVal = targetSettings[key];
    const changed = JSON.stringify(curVal) !== JSON.stringify(tgtVal);
    return {
      key,
      label,
      currentValue: curVal,
      targetValue: tgtVal,
      locked: lockedSet.has(key),
      changed,
    };
  });

  return { rows, targetSettings, lockedKeys: bundle.lockedKeys };
}

export async function recordAdminAudit(params: {
  actorUserId: string;
  actorEmail: string;
  targetType: string;
  targetId: string;
  action: string;
  details?: string;
}): Promise<void> {
  try {
    const db = await getDb();
    await db
      .prepare(
        `INSERT INTO admin_audit_log
           (actor_user_id, actor_email, target_type, target_id, action, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.actorUserId,
        params.actorEmail,
        params.targetType,
        params.targetId,
        params.action,
        params.details ?? "",
        new Date().toISOString()
      );
  } catch {
    // Non-blocking audit log
  }
}
