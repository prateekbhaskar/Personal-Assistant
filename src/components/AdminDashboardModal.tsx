"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Building2,
  Calendar,
  Download,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  Ticket,
  Trash2,
  Unlock,
  Users,
  X,
} from "lucide-react";
import { CalendarSettings, DEFAULT_SETTINGS } from "@/lib/calendar";
import type { ActionKey, UserAccessContext, UserRole } from "@/lib/org";

interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  picture: string;
  orgId: string | null;
  deptId: string | null;
  role: UserRole;
  onboardingCompleted: boolean;
  lastLoginAt: string;
  overrides: Record<string, "allow" | "revoke">;
}

interface AdminOrgRow {
  id: string;
  name: string;
  slug: string;
  domain: string;
  settings: Partial<CalendarSettings>;
  lockedKeys: string[];
}

interface AdminDeptRow {
  id: string;
  orgId: string;
  name: string;
  settings: Partial<CalendarSettings>;
  lockedKeys: string[];
}

interface AdminHolidayRow {
  id: number;
  orgId: string;
  deptId: string;
  date: string;
  name: string;
  isOptional: boolean;
}

interface AdminAuditRow {
  id: number;
  actor_email: string;
  target_type: string;
  target_id: string;
  action: string;
  details: string;
  created_at: string;
}

interface ActionCatalogItem {
  key: ActionKey;
  label: string;
  category: string;
}

interface AdminOverviewData {
  access: UserAccessContext;
  actionCatalog: ActionCatalogItem[];
  roleDefaults: Record<UserRole, ActionKey[]>;
  users: AdminUserRow[];
  organizations: AdminOrgRow[];
  departments: AdminDeptRow[];
  holidays: AdminHolidayRow[];
  auditLogs: AdminAuditRow[];
  health: {
    totalUsers: number;
    onboardedUsers: number;
    gcalConnectedUsers: number;
    jiraConnectedUsers: number;
    orgCount: number;
    deptCount: number;
  };
}

interface AdminDashboardModalProps {
  open: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}

const RULE_FIELDS: Array<{
  key: keyof CalendarSettings;
  label: string;
  type: "number" | "time" | "date";
}> = [
  { key: "paymentCycleStartDay", label: "Cycle Start Day", type: "number" },
  { key: "monthlyLeaveCredit", label: "Monthly Leave Credit", type: "number" },
  { key: "maxLeaveCarryForward", label: "Max Carry Forward", type: "number" },
  { key: "wfoTargetPercent", label: "WFO Target %", type: "number" },
  { key: "allowedWfhPerCycle", label: "Allowed WFH / Cycle", type: "number" },
  { key: "allowedLeavesPerCycle", label: "Allowed Leaves / Cycle", type: "number" },
  { key: "officeHoursLimit", label: "Office Hours Limit", type: "number" },
  { key: "lateCheckinTime", label: "Late Check-in Time", type: "time" },
  { key: "sprintAnchorDate", label: "Sprint Anchor Date", type: "date" },
  { key: "sprintAnchorNumber", label: "Sprint Anchor #", type: "number" },
  { key: "sprintLengthDays", label: "Sprint Length (Days)", type: "number" },
];

export function AdminDashboardModal({
  open,
  onClose,
  onChanged,
}: AdminDashboardModalProps) {
  const [tab, setTab] = useState<"users" | "orgs" | "depts" | "governance" | "enterprise" | "system">("users");
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Governance & Payroll state
  const [govMonth, setGovMonth] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [govOrgId, setGovOrgId] = useState("");
  const [govData, setGovData] = useState<{
    cycleLocks: Array<{
      id: number;
      org_id: string;
      dept_id: string;
      cycle_key: string;
      locked_by: string;
    }>;
    delegations: Array<{
      id: number;
      from_email: string;
      to_email: string;
      start_date: string;
      end_date: string;
    }>;
    inviteCodes: Array<{
      code: string;
      org_id: string;
      dept_id: string;
      role: string;
      uses: number;
    }>;
  } | null>(null);
  const [effortRows, setEffortRows] = useState<
    Array<{
      userId: string;
      name: string;
      email: string;
      deptName: string;
      entryCount: number;
      totalMinutes: number;
      jiraMinutes: number;
    }>
  >([]);
  const [delFromId, setDelFromId] = useState("");
  const [delToId, setDelToId] = useState("");
  const [delStart, setDelStart] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [delEnd, setDelEnd] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [inviteRole, setInviteRole] = useState<UserRole>("member");

  // Enterprise state
  const [entWebhooks, setEntWebhooks] = useState<
    Array<{ id: number; url: string; events: string[] }>
  >([]);
  const [entPolicies, setEntPolicies] = useState<
    Array<{ id: number; title: string; content_md: string }>
  >([]);
  const [entLeaveTypes, setEntLeaveTypes] = useState<
    Array<{ id: number; name: string; annual_quota: number; carry_forward_cap: number }>
  >([]);
  const [whUrl, setWhUrl] = useState("");
  const [whSecret, setWhSecret] = useState("");
  const [polTitle, setPolTitle] = useState("");
  const [polBody, setPolBody] = useState("");
  const [ltName, setLtName] = useState("");
  const [ltQuota, setLtQuota] = useState(12);
  const [wfoRate, setWfoRate] = useState(0);
  const [wfhStipend, setWfhStipend] = useState(0);
  const [simResult, setSimResult] = useState<{
    before: { WFO: number; WFH: number; Leave: number };
    after: { WFO: number; WFH: number; Leave: number };
  } | null>(null);
  const [simWfoTarget, setSimWfoTarget] = useState(60);

  // User search & expanded permissions editor
  const [userQuery, setUserQuery] = useState("");
  const [permUserId, setPermUserId] = useState<string | null>(null);

  // Org editor
  const [editingOrgId, setEditingOrgId] = useState<string>("");
  const [orgName, setOrgName] = useState("");
  const [orgDomain, setOrgDomain] = useState("");
  const [orgSettings, setOrgSettings] = useState<Partial<CalendarSettings>>({});
  const [orgLocked, setOrgLocked] = useState<Set<string>>(new Set());

  // Dept editor
  const [editingDeptId, setEditingDeptId] = useState<string>("");
  const [deptOrgId, setDeptOrgId] = useState<string>("");
  const [deptName, setDeptName] = useState("");
  const [deptSettings, setDeptSettings] = useState<Partial<CalendarSettings>>({});
  const [deptLocked, setDeptLocked] = useState<Set<string>>(new Set());

  // Holiday form
  const [holOrgId, setHolOrgId] = useState("");
  const [holDeptId, setHolDeptId] = useState("");
  const [holDate, setHolDate] = useState("");
  const [holName, setHolName] = useState("");

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      const text = await res.text();
      let json: AdminOverviewData & { error?: string };
      try {
        json = text ? JSON.parse(text) : ({} as AdminOverviewData & { error?: string });
      } catch {
        throw new Error(`Server returned invalid response (${res.status})`);
      }
      if (!res.ok) throw new Error(json.error || `Failed to load admin data (${res.status})`);
      setData(json);
      if (!deptOrgId && json.organizations?.[0]?.id) {
        setDeptOrgId(json.organizations[0].id);
        setHolOrgId(json.organizations[0].id);
      }
      if (!govOrgId && json.organizations?.[0]?.id) {
        setGovOrgId(json.organizations[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data");
    } finally {
      setLoading(false);
    }
  }, [deptOrgId]);

  const fetchGovernance = useCallback(async () => {
    const [govRes, effRes] = await Promise.all([
      fetch("/api/admin/phase2", { cache: "no-store" }),
      fetch(
        `/api/admin/phase2?mode=effort_rollup&month=${encodeURIComponent(
          govMonth
        )}&orgId=${encodeURIComponent(govOrgId)}`,
        { cache: "no-store" }
      ),
    ]);
    if (govRes.ok) setGovData(await govRes.json());
    if (effRes.ok) {
      const ej = await effRes.json();
      setEffortRows(ej.rows ?? []);
    }
  }, [govMonth, govOrgId]);

  useEffect(() => {
    if (open) {
      fetchOverview();
    }
  }, [open, fetchOverview]);

  useEffect(() => {
    if (open && tab === "governance") {
      fetchGovernance();
    }
  }, [open, tab, fetchGovernance]);

  const fetchEnterprise = useCallback(async () => {
    if (!govOrgId) return;
    const res = await fetch(
      `/api/enterprise?orgId=${encodeURIComponent(govOrgId)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const ej = await res.json();
      setEntWebhooks(ej.webhooks ?? []);
      setEntPolicies(ej.policies ?? []);
      setEntLeaveTypes(ej.leaveTypes ?? []);
      if (ej.allowanceRule) {
        setWfoRate(ej.allowanceRule.wfo_daily_rate ?? 0);
        setWfhStipend(ej.allowanceRule.wfh_monthly_stipend ?? 0);
      }
    }
  }, [govOrgId]);

  useEffect(() => {
    if (open && tab === "enterprise") {
      fetchEnterprise();
    }
  }, [open, tab, fetchEnterprise]);

  if (!open) return null;

  const updateUserField = async (
    userId: string,
    patch: { orgId?: string | null; deptId?: string | null; role?: UserRole }
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...patch }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update user");
      await fetchOverview();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user");
    } finally {
      setBusy(false);
    }
  };

  const setActionOverride = async (
    userId: string,
    actionKey: ActionKey,
    effect: "allow" | "revoke" | "inherit"
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "set_action_override",
          userId,
          actionKey,
          effect,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update permission");
      await fetchOverview();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update permission");
    } finally {
      setBusy(false);
    }
  };

  const saveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/orgs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingOrgId || undefined,
          name: orgName,
          domain: orgDomain,
          settings: orgSettings,
          lockedKeys: Array.from(orgLocked),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save organization");
      setEditingOrgId("");
      setOrgName("");
      setOrgDomain("");
      setOrgSettings({});
      setOrgLocked(new Set());
      await fetchOverview();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save org");
    } finally {
      setBusy(false);
    }
  };

  const saveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingDeptId || undefined,
          orgId: deptOrgId,
          name: deptName,
          settings: deptSettings,
          lockedKeys: Array.from(deptLocked),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save department");
      setEditingDeptId("");
      setDeptName("");
      setDeptSettings({});
      setDeptLocked(new Set());
      await fetchOverview();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save dept");
    } finally {
      setBusy(false);
    }
  };

  const addHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId: holOrgId,
          deptId: holDeptId,
          date: holDate,
          name: holName,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to add holiday");
      setHolDate("");
      setHolName("");
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add holiday");
    } finally {
      setBusy(false);
    }
  };

  const deleteHoliday = async (id: number) => {
    setBusy(true);
    try {
      await fetch(`/api/admin/holidays?id=${id}`, { method: "DELETE" });
      await fetchOverview();
    } finally {
      setBusy(false);
    }
  };

  const filteredUsers = (data?.users ?? []).filter(
    (u) =>
      !userQuery.trim() ||
      u.name.toLowerCase().includes(userQuery.toLowerCase()) ||
      u.email.toLowerCase().includes(userQuery.toLowerCase())
  );

  const selectedPermUser = (data?.users ?? []).find((u) => u.id === permUserId);

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="animate-pa-pop flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-main)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-indigo-400" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Admin Dashboard · Hierarchy, Rules & Permissions
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Role: <strong className="text-indigo-400">{data?.access.role ?? "..."}</strong>
                {data?.access.orgName ? ` · ${data.access.orgName}` : ""}
                {data?.access.deptName ? ` / ${data.access.deptName}` : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchOverview}
              disabled={loading}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              title="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-[var(--border-main)] bg-[var(--bg-subtle)] px-5 py-2 text-xs">
          {[
            { id: "users", label: `Users & Permissions (${data?.users.length ?? 0})`, icon: Users },
            { id: "orgs", label: `Organizations (${data?.organizations.length ?? 0})`, icon: Building2 },
            { id: "depts", label: `Departments & Holidays (${data?.departments.length ?? 0})`, icon: Calendar },
            { id: "governance", label: "Governance & Payroll", icon: Ticket },
            { id: "enterprise", label: "Enterprise & Sandbox", icon: Building2 },
            { id: "system", label: "System & Audit Log", icon: Activity },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  tab === t.id
                    ? "bg-indigo-500/20 text-indigo-400 ring-1 ring-indigo-500/40"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-400">
              {error}
            </div>
          )}

          {loading && !data ? (
            <div className="flex h-48 items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading admin overview...
            </div>
          ) : (
            <>
              {/* TAB 1: USERS & PERMISSIONS */}
              {tab === "users" && data && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      placeholder="Search users by name or email..."
                      value={userQuery}
                      onChange={(e) => setUserQuery(e.target.value)}
                      className="w-full max-w-sm rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                    />
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">
                        <tr>
                          <th className="px-3 py-2.5">User</th>
                          <th className="px-3 py-2.5">Organization</th>
                          <th className="px-3 py-2.5">Department</th>
                          <th className="px-3 py-2.5">Role</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-main)]">
                        {filteredUsers.map((u) => {
                          const userDepts = data.departments.filter(
                            (d) => d.orgId === u.orgId
                          );
                          const ovCount = Object.keys(u.overrides).length;
                          return (
                            <tr key={u.id} className="hover:bg-[var(--bg-hover)]">
                              <td className="px-3 py-2">
                                <div className="font-medium text-[var(--text-primary)]">
                                  {u.name || u.email}
                                </div>
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  {u.email}
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  disabled={busy}
                                  value={u.orgId ?? ""}
                                  onChange={(e) =>
                                    updateUserField(u.id, {
                                      orgId: e.target.value || null,
                                      deptId: null,
                                    })
                                  }
                                  className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1 text-xs"
                                >
                                  <option value="">Personal (None)</option>
                                  {data.organizations.map((o) => (
                                    <option key={o.id} value={o.id}>
                                      {o.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  disabled={busy || !u.orgId}
                                  value={u.deptId ?? ""}
                                  onChange={(e) =>
                                    updateUserField(u.id, {
                                      deptId: e.target.value || null,
                                    })
                                  }
                                  className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1 text-xs disabled:opacity-50"
                                >
                                  <option value="">None</option>
                                  {userDepts.map((d) => (
                                    <option key={d.id} value={d.id}>
                                      {d.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  disabled={busy}
                                  value={u.role}
                                  onChange={(e) =>
                                    updateUserField(u.id, {
                                      role: e.target.value as UserRole,
                                    })
                                  }
                                  className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1 text-xs"
                                >
                                  <option value="member">Member</option>
                                  <option value="dept_manager">Dept Manager</option>
                                  <option value="org_admin">Org Admin</option>
                                  {data.access.role === "super_admin" && (
                                    <option value="super_admin">Super Admin</option>
                                  )}
                                </select>
                              </td>
                              <td className="px-3 py-2 text-[11px]">
                                <span
                                  className={`rounded-md px-1.5 py-0.5 ${
                                    u.onboardingCompleted
                                      ? "bg-emerald-500/15 text-emerald-400"
                                      : "bg-amber-500/15 text-amber-400"
                                  }`}
                                >
                                  {u.onboardingCompleted ? "Active" : "Onboarding"}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPermUserId(permUserId === u.id ? null : u.id)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-indigo-400 hover:bg-[var(--bg-hover)]"
                                >
                                  <KeyRound className="h-3 w-3" />
                                  Actions {ovCount > 0 ? `(${ovCount})` : ""}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Per-user Allow / Revoke Action Panel */}
                  {selectedPermUser && (
                    <div className="rounded-2xl border border-indigo-500/30 bg-[var(--bg-subtle)] p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                            Action Button Permissions · {selectedPermUser.name || selectedPermUser.email}
                          </h3>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Role default ({selectedPermUser.role}) can be overridden per action with Allow or Revoke.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPermUserId(null)}
                          className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          Close
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {data.actionCatalog.map((act) => {
                          const roleAllows = (
                            data.roleDefaults[selectedPermUser.role] ?? []
                          ).includes(act.key);
                          const override = selectedPermUser.overrides[act.key];
                          const effective =
                            override === "allow"
                              ? true
                              : override === "revoke"
                              ? false
                              : roleAllows;

                          return (
                            <div
                              key={act.key}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                            >
                              <div>
                                <div className="font-medium text-[var(--text-primary)]">
                                  {act.label}
                                </div>
                                <div className="text-[10px] text-[var(--text-muted)]">
                                  {act.category} ·{" "}
                                  <span
                                    className={
                                      effective
                                        ? "text-emerald-400"
                                        : "text-rose-400"
                                    }
                                  >
                                    {effective ? "Allowed" : "Revoked"}
                                  </span>
                                </div>
                              </div>
                              <select
                                disabled={busy}
                                value={override ?? "inherit"}
                                onChange={(e) =>
                                  setActionOverride(
                                    selectedPermUser.id,
                                    act.key,
                                    e.target.value as "allow" | "revoke" | "inherit"
                                  )
                                }
                                className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1 text-[11px]"
                              >
                                <option value="inherit">
                                  Inherit ({roleAllows ? "Allow" : "Deny"})
                                </option>
                                <option value="allow">Allow</option>
                                <option value="revoke">Revoke</option>
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: ORGANIZATIONS & RULES */}
              {tab === "orgs" && data && (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.4fr]">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                        Existing Organizations
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOrgId("");
                          setOrgName("");
                          setOrgDomain("");
                          setOrgSettings({});
                          setOrgLocked(new Set());
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white"
                      >
                        <Plus className="h-3 w-3" />
                        New Org
                      </button>
                    </div>
                    {data.organizations.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[var(--border-main)] p-5 text-center text-xs text-[var(--text-muted)]">
                        No organizations created yet.
                      </div>
                    ) : (
                      data.organizations.map((o) => (
                        <div
                          key={o.id}
                          onClick={() => {
                            setEditingOrgId(o.id);
                            setOrgName(o.name);
                            setOrgDomain(o.domain);
                            setOrgSettings(o.settings);
                            setOrgLocked(new Set(o.lockedKeys));
                          }}
                          className={`cursor-pointer rounded-xl border p-3 transition ${
                            editingOrgId === o.id
                              ? "border-indigo-500 bg-indigo-500/10"
                              : "border-[var(--border-main)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                              {o.name}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)]">
                              {o.lockedKeys.length} locked
                            </span>
                          </div>
                          {o.domain && (
                            <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                              Auto-domains: {o.domain}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={saveOrg}
                    className="space-y-4 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4"
                  >
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      {editingOrgId ? `Edit Organization (${orgName})` : "Create Organization"}
                    </h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        placeholder="Organization Name"
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                        className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Email Domains (comma-separated, e.g. acme.com, acme.io)"
                        value={orgDomain}
                        onChange={(e) => setOrgDomain(e.target.value)}
                        className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {RULE_FIELDS.map((f) => {
                        const val =
                          orgSettings[f.key] ?? DEFAULT_SETTINGS[f.key];
                        const locked = orgLocked.has(f.key);
                        return (
                          <div
                            key={f.key}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2"
                          >
                            <div className="flex-1">
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {f.label}
                              </div>
                              <input
                                type={f.type}
                                step={f.type === "number" ? "0.25" : undefined}
                                value={String(val ?? "")}
                                onChange={(e) =>
                                  setOrgSettings((prev) => ({
                                    ...prev,
                                    [f.key]:
                                      f.type === "number"
                                        ? Number(e.target.value)
                                        : e.target.value,
                                  }))
                                }
                                className="mt-0.5 w-full bg-transparent text-xs font-medium text-[var(--text-primary)] outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setOrgLocked((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(f.key)) next.delete(f.key);
                                  else next.add(f.key);
                                  return next;
                                })
                              }
                              title="Lock rule so members cannot override"
                              className={`rounded-lg p-1.5 text-[10px] ${
                                locked
                                  ? "bg-amber-500/20 text-amber-400"
                                  : "text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                              }`}
                            >
                              <Lock className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        Save Organization
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 3: DEPARTMENTS & HOLIDAYS */}
              {tab === "depts" && data && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.4fr]">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                          Departments
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDeptId("");
                            setDeptName("");
                            setDeptSettings({});
                            setDeptLocked(new Set());
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white"
                        >
                          <Plus className="h-3 w-3" />
                          New Dept
                        </button>
                      </div>
                      {data.departments.map((d) => {
                        const parentOrg = data.organizations.find(
                          (o) => o.id === d.orgId
                        );
                        return (
                          <div
                            key={d.id}
                            onClick={() => {
                              setEditingDeptId(d.id);
                              setDeptOrgId(d.orgId);
                              setDeptName(d.name);
                              setDeptSettings(d.settings);
                              setDeptLocked(new Set(d.lockedKeys));
                            }}
                            className={`cursor-pointer rounded-xl border p-3 transition ${
                              editingDeptId === d.id
                                ? "border-indigo-500 bg-indigo-500/10"
                                : "border-[var(--border-main)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
                            }`}
                          >
                            <div className="text-xs font-semibold text-[var(--text-primary)]">
                              {d.name}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              Org: {parentOrg?.name ?? d.orgId} · {d.lockedKeys.length} locked
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <form
                      onSubmit={saveDept}
                      className="space-y-4 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4"
                    >
                      <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                        {editingDeptId ? `Edit Department (${deptName})` : "Create Department"}
                      </h3>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <select
                          required
                          value={deptOrgId}
                          onChange={(e) => setDeptOrgId(e.target.value)}
                          className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                        >
                          <option value="">Select Organization...</option>
                          {data.organizations.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          required
                          placeholder="Department Name (e.g. Engineering)"
                          value={deptName}
                          onChange={(e) => setDeptName(e.target.value)}
                          className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {RULE_FIELDS.map((f) => {
                          const val = deptSettings[f.key] ?? "";
                          const locked = deptLocked.has(f.key);
                          return (
                            <div
                              key={f.key}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2"
                            >
                              <div className="flex-1">
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  {f.label}
                                </div>
                                <input
                                  type={f.type}
                                  placeholder="Inherit from Org"
                                  step={f.type === "number" ? "0.25" : undefined}
                                  value={String(val)}
                                  onChange={(e) =>
                                    setDeptSettings((prev) => {
                                      const next = { ...prev };
                                      if (e.target.value === "") {
                                        delete next[f.key];
                                      } else {
                                        (next as Record<string, unknown>)[f.key] =
                                          f.type === "number"
                                            ? Number(e.target.value)
                                            : e.target.value;
                                      }
                                      return next;
                                    })
                                  }
                                  className="mt-0.5 w-full bg-transparent text-xs font-medium text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeptLocked((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(f.key)) next.delete(f.key);
                                    else next.add(f.key);
                                    return next;
                                  })
                                }
                                className={`rounded-lg p-1.5 ${
                                  locked
                                    ? "bg-amber-500/20 text-amber-400"
                                    : "text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                                }`}
                              >
                                <Lock className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={busy || !deptOrgId}
                          className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          Save Department
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Shared Holidays */}
                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                    <h3 className="mb-3 text-xs font-semibold text-[var(--text-primary)]">
                      Shared Organization & Department Holidays
                    </h3>
                    <form
                      onSubmit={addHoliday}
                      className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_140px_1.5fr_auto]"
                    >
                      <select
                        required
                        value={holOrgId}
                        onChange={(e) => {
                          setHolOrgId(e.target.value);
                          setHolDeptId("");
                        }}
                        className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                      >
                        <option value="">Organization...</option>
                        {data.organizations.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={holDeptId}
                        onChange={(e) => setHolDeptId(e.target.value)}
                        className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                      >
                        <option value="">All Departments</option>
                        {data.departments
                          .filter((d) => d.orgId === holOrgId)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                      </select>
                      <input
                        type="date"
                        required
                        value={holDate}
                        onChange={(e) => setHolDate(e.target.value)}
                        className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Holiday Name"
                        value={holName}
                        onChange={(e) => setHolName(e.target.value)}
                        className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={busy || !holOrgId}
                        className="rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                      >
                        Add Holiday
                      </button>
                    </form>

                    <div className="flex flex-wrap gap-2">
                      {data.holidays.map((h) => (
                        <div
                          key={h.id}
                          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs"
                        >
                          <span className="font-mono text-[11px] text-sky-400">
                            {h.date}
                          </span>
                          <span className="font-medium text-[var(--text-primary)]">
                            {h.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteHoliday(h.id)}
                            className="text-[var(--text-muted)] hover:text-rose-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: GOVERNANCE & PAYROLL */}
              {tab === "governance" && data && (
                <div className="space-y-6">
                  {/* Cycle Lock & Payroll Export */}
                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                        Cycle Lock / Freeze &amp; Payroll HR Export
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={govOrgId}
                          onChange={(e) => setGovOrgId(e.target.value)}
                          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                        >
                          <option value="">All Organizations</option>
                          {data.organizations.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="month"
                          value={govMonth}
                          onChange={(e) => setGovMonth(e.target.value)}
                          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy || !govOrgId}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await fetch("/api/admin/phase2", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  mode: "lock_cycle",
                                  orgId: govOrgId,
                                  cycleKey: govMonth,
                                }),
                              });
                              await fetchGovernance();
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-50"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          Freeze Cycle
                        </button>
                        <a
                          href={`/api/admin/phase2?mode=payroll_csv&month=${encodeURIComponent(
                            govMonth
                          )}&orgId=${encodeURIComponent(govOrgId)}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Payroll CSV
                        </a>
                      </div>
                    </div>

                    {govData && govData.cycleLocks.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {govData.cycleLocks.map((cl) => (
                          <div
                            key={cl.id}
                            className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-400"
                          >
                            <Lock className="h-3 w-3" />
                            <span>
                              {cl.cycle_key} ({cl.org_id})
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch("/api/admin/phase2", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    mode: "unlock_cycle",
                                    id: cl.id,
                                  }),
                                });
                                await fetchGovernance();
                              }}
                              title="Unlock cycle"
                              className="hover:text-white"
                            >
                              <Unlock className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Department Effort Rollup */}
                  <div className="overflow-hidden rounded-2xl border border-[var(--border-main)]">
                    <div className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)]">
                      Department Effort &amp; Jira Rollup ({govMonth})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">
                          <tr>
                            <th className="px-4 py-2">Member</th>
                            <th className="px-4 py-2">Department</th>
                            <th className="px-4 py-2 text-right">Entries</th>
                            <th className="px-4 py-2 text-right">Total Logged</th>
                            <th className="px-4 py-2 text-right">Jira Synced</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-main)]">
                          {effortRows.map((er) => (
                            <tr key={er.userId}>
                              <td className="px-4 py-2 font-medium text-[var(--text-primary)]">
                                {er.name}
                              </td>
                              <td className="px-4 py-2 text-[var(--text-secondary)]">
                                {er.deptName}
                              </td>
                              <td className="px-4 py-2 text-right tabular-nums">
                                {er.entryCount}
                              </td>
                              <td className="px-4 py-2 text-right tabular-nums text-sky-400">
                                {(er.totalMinutes / 60).toFixed(2)}h
                              </td>
                              <td className="px-4 py-2 text-right tabular-nums text-emerald-400">
                                {(er.jiraMinutes / 60).toFixed(2)}h
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Invite Codes & Delegations */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                          Organization Invite Codes
                        </h4>
                        <div className="flex items-center gap-2">
                          <select
                            value={inviteRole}
                            onChange={(e) =>
                              setInviteRole(e.target.value as UserRole)
                            }
                            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-1 text-xs"
                          >
                            <option value="member">Member</option>
                            <option value="dept_manager">Dept Manager</option>
                            <option value="org_admin">Org Admin</option>
                          </select>
                          <button
                            type="button"
                            disabled={busy || !govOrgId}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await fetch("/api/admin/phase2", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    mode: "create_invite",
                                    orgId: govOrgId,
                                    role: inviteRole,
                                  }),
                                });
                                await fetchGovernance();
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                          >
                            Generate Code
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        {(govData?.inviteCodes ?? []).map((ic) => (
                          <div
                            key={ic.code}
                            className="flex items-center justify-between rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs"
                          >
                            <div>
                              <span className="font-mono font-bold text-indigo-400">
                                {ic.code}
                              </span>{" "}
                              <span className="text-[11px] text-[var(--text-muted)]">
                                · {ic.role} · {ic.uses} used
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch("/api/admin/phase2", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    mode: "delete_invite",
                                    code: ic.code,
                                  }),
                                });
                                await fetchGovernance();
                              }}
                              className="text-[var(--text-muted)] hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4 space-y-3">
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                        Acting Manager Delegations
                      </h4>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={delFromId}
                          onChange={(e) => setDelFromId(e.target.value)}
                          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                        >
                          <option value="">From Manager...</option>
                          {data.users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name || u.email}
                            </option>
                          ))}
                        </select>
                        <select
                          value={delToId}
                          onChange={(e) => setDelToId(e.target.value)}
                          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                        >
                          <option value="">To Acting User...</option>
                          {data.users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name || u.email}
                            </option>
                          ))}
                        </select>
                        <input
                          type="date"
                          value={delStart}
                          onChange={(e) => setDelStart(e.target.value)}
                          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                        />
                        <input
                          type="date"
                          value={delEnd}
                          onChange={(e) => setDelEnd(e.target.value)}
                          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy || !govOrgId || !delFromId || !delToId}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await fetch("/api/admin/phase2", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                mode: "add_delegation",
                                orgId: govOrgId,
                                fromUserId: delFromId,
                                toUserId: delToId,
                                startDate: delStart,
                                endDate: delEnd,
                              }),
                            });
                            await fetchGovernance();
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                      >
                        Add Delegation
                      </button>
                      <div className="space-y-1.5">
                        {(govData?.delegations ?? []).map((del) => (
                          <div
                            key={del.id}
                            className="flex items-center justify-between rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs"
                          >
                            <span>
                              {del.from_email} → {del.to_email} ({del.start_date}..
                              {del.end_date})
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch("/api/admin/phase2", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    mode: "delete_delegation",
                                    id: del.id,
                                  }),
                                });
                                await fetchGovernance();
                              }}
                              className="text-[var(--text-muted)] hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: ENTERPRISE & SANDBOX */}
              {tab === "enterprise" && data && (
                <div className="space-y-5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[var(--text-muted)]">Target Org:</span>
                    <select
                      value={govOrgId}
                      onChange={(e) => setGovOrgId(e.target.value)}
                      className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs"
                    >
                      <option value="">Select Organization...</option>
                      {data.organizations.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {/* Webhooks */}
                    <div className="space-y-2.5 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                      <h4 className="text-xs font-semibold">Outbound Webhooks</h4>
                      <div className="flex gap-2">
                        <input
                          type="url"
                          placeholder="https://hooks.example.com/..."
                          value={whUrl}
                          onChange={(e) => setWhUrl(e.target.value)}
                          className="flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Secret"
                          value={whSecret}
                          onChange={(e) => setWhSecret(e.target.value)}
                          className="w-24 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={!govOrgId || !whUrl.trim()}
                          onClick={async () => {
                            await fetch("/api/enterprise", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                mode: "save_webhook",
                                orgId: govOrgId,
                                url: whUrl,
                                secret: whSecret,
                              }),
                            });
                            setWhUrl("");
                            setWhSecret("");
                            await fetchEnterprise();
                          }}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                        >
                          Add
                        </button>
                      </div>
                      {entWebhooks.map((w) => (
                        <div
                          key={w.id}
                          className="flex items-center justify-between rounded-lg bg-[var(--bg-card)] px-3 py-1.5 text-xs"
                        >
                          <span className="truncate font-mono text-[11px]">{w.url}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await fetch("/api/enterprise", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  mode: "delete_webhook",
                                  id: w.id,
                                }),
                              });
                              await fetchEnterprise();
                            }}
                            className="text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Allowance Rates */}
                    <div className="space-y-2.5 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                      <h4 className="text-xs font-semibold">WFO / WFH Stipend Rates</h4>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] text-[var(--text-muted)]">
                            WFO Daily Rate
                          </label>
                          <input
                            type="number"
                            value={wfoRate}
                            onChange={(e) => setWfoRate(Number(e.target.value))}
                            className="mt-0.5 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-[var(--text-muted)]">
                            WFH Monthly Stipend
                          </label>
                          <input
                            type="number"
                            value={wfhStipend}
                            onChange={(e) => setWfhStipend(Number(e.target.value))}
                            className="mt-0.5 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!govOrgId}
                        onClick={async () => {
                          await fetch("/api/enterprise", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              mode: "save_allowance",
                              orgId: govOrgId,
                              wfoDailyRate: wfoRate,
                              wfhMonthlyStipend: wfhStipend,
                            }),
                          });
                        }}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                      >
                        Save Rates
                      </button>
                    </div>

                    {/* Policy Handbook Editor */}
                    <div className="space-y-2.5 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                      <h4 className="text-xs font-semibold">Publish Org Policy Handbook</h4>
                      <input
                        type="text"
                        placeholder="Policy Title (e.g. Leave & WFO Policy)"
                        value={polTitle}
                        onChange={(e) => setPolTitle(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                      />
                      <textarea
                        rows={3}
                        placeholder="Markdown or plain guidelines..."
                        value={polBody}
                        onChange={(e) => setPolBody(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] p-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!govOrgId || !polTitle.trim()}
                        onClick={async () => {
                          await fetch("/api/enterprise", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              mode: "save_policy",
                              orgId: govOrgId,
                              title: polTitle,
                              contentMd: polBody,
                            }),
                          });
                          setPolTitle("");
                          setPolBody("");
                          await fetchEnterprise();
                        }}
                        className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                      >
                        Publish Policy
                      </button>
                      {entPolicies.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-lg bg-[var(--bg-card)] px-3 py-1.5 text-xs"
                        >
                          <span>{p.title}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await fetch("/api/enterprise", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  mode: "delete_policy",
                                  id: p.id,
                                }),
                              });
                              await fetchEnterprise();
                            }}
                            className="text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Custom Leave Types + Rule Sandbox */}
                    <div className="space-y-4 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold">Custom Leave Types</h4>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Type (e.g. Sick Leave)"
                            value={ltName}
                            onChange={(e) => setLtName(e.target.value)}
                            className="flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="number"
                            value={ltQuota}
                            onChange={(e) => setLtQuota(Number(e.target.value))}
                            className="w-20 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={!govOrgId || !ltName.trim()}
                            onClick={async () => {
                              await fetch("/api/enterprise", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  mode: "save_leave_type",
                                  orgId: govOrgId,
                                  name: ltName,
                                  annualQuota: ltQuota,
                                }),
                              });
                              setLtName("");
                              await fetchEnterprise();
                            }}
                            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                          >
                            Add
                          </button>
                        </div>
                        {entLeaveTypes.map((lt) => (
                          <div
                            key={lt.id}
                            className="flex items-center justify-between rounded-lg bg-[var(--bg-card)] px-3 py-1.5 text-xs"
                          >
                            <span>
                              {lt.name} ({lt.annual_quota}/yr)
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch("/api/enterprise", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    mode: "delete_leave_type",
                                    id: lt.id,
                                  }),
                                });
                                await fetchEnterprise();
                              }}
                              className="text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>

                      <div className="border-t border-[var(--border-main)] pt-3 space-y-2">
                        <h4 className="text-xs font-semibold">Rule Sandbox Simulator</h4>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            value={simWfoTarget}
                            onChange={(e) => setSimWfoTarget(Number(e.target.value))}
                            className="w-24 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch("/api/enterprise", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  mode: "simulate_rules",
                                  proposedSettings: { wfoTargetPercent: simWfoTarget },
                                }),
                              });
                              if (res.ok) setSimResult(await res.json());
                            }}
                            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white"
                          >
                            Simulate WFO Target %
                          </button>
                        </div>
                        {simResult && (
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            Current: WFO {simResult.before.WFO}, WFH {simResult.before.WFH} →
                            Simulated: WFO {simResult.after.WFO}, WFH {simResult.after.WFH}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: SYSTEM & AUDIT LOG */}
              {tab === "system" && data && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {[
                      { label: "Total Users", val: data.health.totalUsers },
                      { label: "Onboarded", val: data.health.onboardedUsers },
                      { label: "Organizations", val: data.health.orgCount },
                      { label: "Departments", val: data.health.deptCount },
                      { label: "Google Sync", val: data.health.gcalConnectedUsers },
                      { label: "Jira Connected", val: data.health.jiraConnectedUsers },
                    ].map((m) => (
                      <div
                        key={m.label}
                        className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3"
                      >
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {m.label}
                        </div>
                        <div className="mt-1 text-lg font-bold text-[var(--text-primary)]">
                          {m.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="overflow-hidden rounded-xl border border-[var(--border-main)]">
                    <div className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)]">
                      Admin Governance Audit Log
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-main)]">
                      {data.auditLogs.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                          No admin governance actions recorded yet.
                        </div>
                      ) : (
                        data.auditLogs.map((log) => (
                          <div
                            key={log.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-indigo-400">
                                {log.actor_email}
                              </span>{" "}
                              <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-mono">
                                {log.action}
                              </span>{" "}
                              <span className="text-[var(--text-primary)]">
                                {log.details}
                              </span>
                            </div>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {new Date(log.created_at).toLocaleString()}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
