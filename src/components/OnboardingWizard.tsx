"use client";

import { useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  CalendarSettings,
  CalendarStatus,
  DEFAULT_SETTINGS,
} from "@/lib/calendar";

interface OrgOption {
  id: string;
  name: string;
  slug: string;
  domain: string;
  settings: Partial<CalendarSettings>;
  lockedKeys: string[];
  matchesUserDomain: boolean;
}

interface DeptOption {
  id: string;
  orgId: string;
  name: string;
  settings: Partial<CalendarSettings>;
  lockedKeys: string[];
}

interface OnboardingWizardProps {
  userEmail: string;
  userName: string;
  onComplete: () => Promise<void>;
}

export function OnboardingWizard({
  userEmail,
  userName,
  onComplete,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [depts, setDepts] = useState<DeptOption[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>("");
  const [selectedDeptId, setSelectedDeptId] = useState<string>("");
  const [inviteCode, setInviteCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [lockedKeys, setLockedKeys] = useState<Set<string>>(new Set());

  const [form, setForm] = useState<CalendarSettings>({
    ...DEFAULT_SETTINGS,
    openingBalance: 0,
  });
  const [jiraBaseUrl, setJiraBaseUrl] = useState("");
  const [jiraEmail, setJiraEmail] = useState(userEmail);
  const [jiraToken, setJiraToken] = useState("");
  const [jiraProject, setJiraProject] = useState("");

  const [saving, setSaving] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/orgs", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!json) return;
        const orgList = Array.isArray(json.organizations)
          ? (json.organizations as OrgOption[])
          : [];
        const deptList = Array.isArray(json.departments)
          ? (json.departments as DeptOption[])
          : [];
        setOrgs(orgList);
        setDepts(deptList);
        const matched = orgList.find((o) => o.matchesUserDomain);
        if (matched) {
          setSelectedOrgId(matched.id);
        }
      })
      .catch(() => {});
  }, []);

  // Apply Org + Dept template defaults whenever selection changes
  useEffect(() => {
    const org = orgs.find((o) => o.id === selectedOrgId);
    const dept = depts.find((d) => d.id === selectedDeptId);
    const nextLocked = new Set<string>([
      ...(org?.lockedKeys ?? []),
      ...(dept?.lockedKeys ?? []),
    ]);
    setLockedKeys(nextLocked);
    setForm((prev) => ({
      ...DEFAULT_SETTINGS,
      openingBalance: prev.openingBalance,
      ...(org?.settings ?? {}),
      ...(dept?.settings ?? {}),
    }));
  }, [selectedOrgId, selectedDeptId, orgs, depts]);

  const availableDepts = depts.filter((d) => d.orgId === selectedOrgId);

  const handleRestoreBackup = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setRestoring(true);
    setError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Backup restore failed");
      await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId: null, deptId: null, settings: {} }),
      });
      await onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restore backup");
    } finally {
      setRestoring(false);
    }
  };

  const handleFinish = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId: selectedOrgId || null,
          deptId: selectedDeptId || null,
          settings: form,
          jira:
            jiraBaseUrl.trim() && jiraToken.trim()
              ? {
                  baseUrl: jiraBaseUrl.trim(),
                  email: jiraEmail.trim(),
                  apiToken: jiraToken.trim(),
                  defaultProjectKey: jiraProject.trim(),
                }
              : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save setup");
      await onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save setup");
    } finally {
      setSaving(false);
    }
  };

  const isLocked = (key: keyof CalendarSettings) => lockedKeys.has(key);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-page)] p-4 text-[var(--text-primary)]">
      <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-main)] bg-[var(--bg-subtle)] px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold">
                Welcome, {userName || userEmail}
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Let&apos;s configure your workspace rules before booting your dashboard.
              </p>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
            {restoring ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5 text-sky-500" />
            )}
            Restore Backup (.json)
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleRestoreBackup}
              disabled={restoring}
            />
          </label>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-4 border-b border-[var(--border-main)] text-center text-[11px] font-medium">
          {[
            { n: 1, label: "1. Organization" },
            { n: 2, label: "2. Leave & Cycle" },
            { n: 3, label: "3. Rules & Sprint" },
            { n: 4, label: "4. Integrations" },
          ].map((item) => (
            <button
              key={item.n}
              type="button"
              onClick={() => setStep(item.n as 1 | 2 | 3 | 4)}
              className={`py-2.5 transition ${
                step === item.n
                  ? "border-b-2 border-indigo-500 bg-indigo-500/10 text-indigo-400"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-400">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                <div>
                  Select your <strong>Organization</strong> and{" "}
                  <strong>Department</strong> to inherit company rules, or leave
                  them blank to run in <strong>Personal Mode</strong> (you can
                  join or switch an organization anytime later in Settings).
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Organization (Optional)
                  </label>
                  <select
                    value={selectedOrgId}
                    onChange={(e) => {
                      setSelectedOrgId(e.target.value);
                      setSelectedDeptId("");
                    }}
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  >
                    <option value="">— Keep Blank (Personal Mode) —</option>
                    {orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.matchesUserDomain ? " (Matches your email domain)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Department (Optional)
                  </label>
                  <select
                    value={selectedDeptId}
                    disabled={!selectedOrgId || availableDepts.length === 0}
                    onChange={(e) => setSelectedDeptId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] disabled:opacity-50"
                  >
                    <option value="">
                      {selectedOrgId
                        ? availableDepts.length
                          ? "— No Specific Department —"
                          : "— No Departments Configured —"
                        : "— Select an Organization First —"}
                    </option>
                    {availableDepts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3">
                <input
                  type="text"
                  placeholder="Have an Invite Code? (e.g. A1B2C3D4)"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  className="flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 font-mono text-xs uppercase"
                />
                <button
                  type="button"
                  disabled={redeeming || !inviteCode.trim()}
                  onClick={async () => {
                    setRedeeming(true);
                    setError(null);
                    try {
                      const res = await fetch("/api/admin/phase2", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          mode: "redeem_invite",
                          code: inviteCode,
                        }),
                      });
                      const json = await res.json();
                      if (!res.ok) throw new Error(json.error || "Invalid code");
                      if (json.orgId) setSelectedOrgId(json.orgId);
                      if (json.deptId) setSelectedDeptId(json.deptId);
                      setInviteCode("");
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : "Failed to redeem"
                      );
                    } finally {
                      setRedeeming(false);
                    }
                  }}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {redeeming ? "Applying..." : "Apply Invite"}
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Opening Leave Balance
                </label>
                <input
                  type="number"
                  step="0.25"
                  value={form.openingBalance}
                  onChange={(e) =>
                    setForm({ ...form, openingBalance: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                  Monthly Leave Credit
                  {isLocked("monthlyLeaveCredit") && <Lock className="h-3 w-3 text-amber-400" />}
                </label>
                <input
                  type="number"
                  step="0.25"
                  disabled={isLocked("monthlyLeaveCredit")}
                  value={form.monthlyLeaveCredit}
                  onChange={(e) =>
                    setForm({ ...form, monthlyLeaveCredit: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                  Payment Cycle Start Day (1–28)
                  {isLocked("paymentCycleStartDay") && <Lock className="h-3 w-3 text-amber-400" />}
                </label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  disabled={isLocked("paymentCycleStartDay")}
                  value={form.paymentCycleStartDay}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      paymentCycleStartDay: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                  Default Weekday Mode
                  {isLocked("defaultWeekdayStatus") && <Lock className="h-3 w-3 text-amber-400" />}
                </label>
                <select
                  disabled={isLocked("defaultWeekdayStatus")}
                  value={form.defaultWeekdayStatus}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultWeekdayStatus: e.target.value as CalendarStatus,
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                >
                  <option value="WFO">WFO (Work From Office)</option>
                  <option value="WFH">WFH (Work From Home)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                  Max Leave Carry Forward (0 = No Cap)
                  {isLocked("maxLeaveCarryForward") && <Lock className="h-3 w-3 text-amber-400" />}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  disabled={isLocked("maxLeaveCarryForward")}
                  value={form.maxLeaveCarryForward}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      maxLeaveCarryForward: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                  Annual Cycle Start Month
                  {isLocked("annualCycleStartMonth") && <Lock className="h-3 w-3 text-amber-400" />}
                </label>
                <select
                  disabled={isLocked("annualCycleStartMonth")}
                  value={form.annualCycleStartMonth}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      annualCycleStartMonth: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                >
                  <option value={0}>Rolling (No Annual Cap)</option>
                  <option value={1}>January</option>
                  <option value={4}>April (FY)</option>
                  <option value={7}>July</option>
                  <option value={10}>October</option>
                </select>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  WFO Target %
                </label>
                <input
                  type="number"
                  disabled={isLocked("wfoTargetPercent")}
                  value={form.wfoTargetPercent}
                  onChange={(e) =>
                    setForm({ ...form, wfoTargetPercent: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Allowed WFH / Cycle
                </label>
                <input
                  type="number"
                  disabled={isLocked("allowedWfhPerCycle")}
                  value={form.allowedWfhPerCycle}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      allowedWfhPerCycle: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Allowed Leaves / Cycle
                </label>
                <input
                  type="number"
                  disabled={isLocked("allowedLeavesPerCycle")}
                  value={form.allowedLeavesPerCycle}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      allowedLeavesPerCycle: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Office Hours Limit
                </label>
                <input
                  type="number"
                  step="0.5"
                  disabled={isLocked("officeHoursLimit")}
                  value={form.officeHoursLimit}
                  onChange={(e) =>
                    setForm({ ...form, officeHoursLimit: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Late Check-In Time
                </label>
                <input
                  type="time"
                  disabled={isLocked("lateCheckinTime")}
                  value={form.lateCheckinTime}
                  onChange={(e) =>
                    setForm({ ...form, lateCheckinTime: e.target.value })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Comp-Off Validity (Days)
                </label>
                <input
                  type="number"
                  disabled={isLocked("compOffValidityDays")}
                  value={form.compOffValidityDays}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      compOffValidityDays: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Sprint Anchor Date
                </label>
                <input
                  type="date"
                  disabled={isLocked("sprintAnchorDate")}
                  value={form.sprintAnchorDate}
                  onChange={(e) =>
                    setForm({ ...form, sprintAnchorDate: e.target.value })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Sprint Anchor Number
                </label>
                <input
                  type="number"
                  disabled={isLocked("sprintAnchorNumber")}
                  value={form.sprintAnchorNumber}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      sprintAnchorNumber: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Sprint Length (Days)
                </label>
                <input
                  type="number"
                  disabled={isLocked("sprintLengthDays")}
                  value={form.sprintLengthDays}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      sprintLengthDays: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-muted)]">
                Optional: Connect Jira now, or leave blank and configure later in
                the Jira tab / Settings.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="url"
                  placeholder="Jira Base URL (https://your-org.atlassian.net)"
                  value={jiraBaseUrl}
                  onChange={(e) => setJiraBaseUrl(e.target.value)}
                  className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                />
                <input
                  type="email"
                  placeholder="Jira Account Email"
                  value={jiraEmail}
                  onChange={(e) => setJiraEmail(e.target.value)}
                  className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                />
                <input
                  type="password"
                  placeholder="Jira API Token"
                  value={jiraToken}
                  onChange={(e) => setJiraToken(e.target.value)}
                  className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Default Project Key (e.g. WP)"
                  value={jiraProject}
                  onChange={(e) => setJiraProject(e.target.value)}
                  className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-main)] px-6 py-4">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-main)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Back
          </button>

          {step < 4 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(4, s + 1) as 1 | 2 | 3 | 4)}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              Finish Setup & Boot Dashboard
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
