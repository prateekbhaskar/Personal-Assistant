"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  Flame,
  GitCommit,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
  X,
} from "lucide-react";

interface ProductivityHubModalProps {
  open: boolean;
  today: string;
  onClose: () => void;
  onDataChanged: () => Promise<void>;
}

interface ProductivityPayload {
  taskBundles: Array<{
    id: number;
    name: string;
    items: Array<{ task: string; ticket?: string; minutes: number }>;
  }>;
  expiringCompOffs: Array<{
    earnedOn: string;
    expiresOn: string;
    daysLeft: number;
  }>;
  blockerRadar: Array<{ task: string; count: number; lastDate: string }>;
  consistencyStreak: number;
  yearInReview: {
    year: string;
    wfo: number;
    wfh: number;
    leaves: number;
    coPlus: number;
    totalHoursLogged: number;
  };
  allowanceSummary: {
    wfoDays: number;
    wfhDays: number;
    wfoRate: number;
    wfhStipend: number;
    totalAllowance: number;
    currency: string;
  } | null;
}

export function ProductivityHubModal({
  open,
  today,
  onClose,
  onDataChanged,
}: ProductivityHubModalProps) {
  const [tab, setTab] = useState<"smart" | "bundles" | "forecast" | "handbook">(
    "smart"
  );
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [prod, setProd] = useState<ProductivityPayload | null>(null);
  const [gcalDrafts, setGcalDrafts] = useState<
    Array<{ id: string; task: string; minutes: number }>
  >([]);
  const [gcalAttendance, setGcalAttendance] = useState<{
    status: string;
    reason: string;
  } | null>(null);

  const [ghRepo, setGhRepo] = useState("");
  const [ghSuggestions, setGhSuggestions] = useState<
    Array<{ id: string; task: string; ticket: string; minutes: number }>
  >([]);

  const [policies, setPolicies] = useState<
    Array<{ id: number; title: string; content_md: string; updated_by: string }>
  >([]);
  const [leaveTypes, setLeaveTypes] = useState<
    Array<{ id: number; name: string; annual_quota: number; carry_forward_cap: number }>
  >([]);

  // Bundle builder
  const [bundleName, setBundleName] = useState("");
  const [bundleTask, setBundleTask] = useState("");
  const [bundleTicket, setBundleTicket] = useState("");
  const [bundleMinutes, setBundleMinutes] = useState(30);

  // Split hours
  const [splitMinutes, setSplitMinutes] = useState(480);
  const [splitTickets, setSplitTickets] = useState("");

  const fetchHub = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, gRes, eRes] = await Promise.all([
        fetch("/api/productivity", { cache: "no-store" }),
        fetch(
          `/api/integrations/smart?mode=gcal_suggestions&date=${encodeURIComponent(
            today
          )}`,
          { cache: "no-store" }
        ),
        fetch("/api/enterprise", { cache: "no-store" }),
      ]);
      if (pRes.ok) setProd(await pRes.json());
      if (gRes.ok) {
        const gj = await gRes.json();
        setGcalDrafts(gj.meetingDrafts ?? []);
        setGcalAttendance(gj.attendanceSuggestion ?? null);
      }
      if (eRes.ok) {
        const ej = await eRes.json();
        setPolicies(ej.policies ?? []);
        setLeaveTypes(ej.leaveTypes ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load hub");
    } finally {
      setLoading(false);
    }
  }, [today]);

  useEffect(() => {
    if (open) fetchHub();
  }, [open, fetchHub]);

  if (!open) return null;

  const addDailyTask = async (task: string, ticket: string, minutes: number) => {
    setBusy(true);
    try {
      const res = await fetch("/api/daily-worklog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: today,
          task,
          ticket,
          status: "Done",
          duration: `${minutes}m`,
        }),
      });
      if (res.ok) {
        setBanner(`Added "${task}" (${minutes}m) to Daily Worklog.`);
        await onDataChanged();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleBiometricCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const csv = await file.text();
      const res = await fetch("/api/integrations/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "biometric_import", csv }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Biometric import failed");
      setBanner(`Imported biometric punches for ${json.updated} day(s).`);
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="animate-pa-pop flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-main)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Smart Hub · Suggestions, Bundles, Forecasting &amp; Handbook
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Automation helpers, insights, and organization policies
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchHub}
              disabled={loading}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-[var(--border-main)] bg-[var(--bg-subtle)] px-5 py-2 text-xs">
          {[
            { id: "smart", label: "Smart Suggestions", icon: Calendar },
            { id: "bundles", label: "Task Bundles & Split Hours", icon: Layers },
            { id: "forecast", label: "Forecasting & Year Review", icon: Award },
            { id: "handbook", label: "Org Policy Handbook", icon: BookOpen },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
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

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {banner && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-400">
              {banner}
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-400">
              {error}
            </div>
          )}

          {loading && !prod ? (
            <div className="flex h-44 items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading Smart Hub...
            </div>
          ) : (
            <>
              {/* TAB 1: SMART SUGGESTIONS */}
              {tab === "smart" && (
                <div className="space-y-5">
                  {gcalAttendance && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
                      <div>
                        <strong className="text-amber-400">
                          Google Calendar Suggestion:
                        </strong>{" "}
                        Event &ldquo;{gcalAttendance.reason}&rdquo; suggests marking{" "}
                        <strong>{today}</strong> as{" "}
                        <strong>{gcalAttendance.status}</strong>.
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await fetch("/api/calendar", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                date: today,
                                status: gcalAttendance.status,
                                note: gcalAttendance.reason,
                              }),
                            });
                            setBanner(
                              `Marked ${today} as ${gcalAttendance.status}.`
                            );
                            await onDataChanged();
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                      >
                        Apply {gcalAttendance.status}
                      </button>
                    </div>
                  )}

                  {/* Google Calendar Meetings */}
                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4 space-y-2.5">
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      Today&apos;s Google Calendar Meetings → Daily Worklog Drafts ({gcalDrafts.length})
                    </h3>
                    {gcalDrafts.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        No timed Google Calendar meetings found for {today}.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {gcalDrafts.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                          >
                            <span>
                              <strong>{m.task}</strong>{" "}
                              <span className="text-[var(--text-muted)]">
                                ({m.minutes}m)
                              </span>
                            </span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => addDailyTask(m.task, "", m.minutes)}
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-sky-500"
                            >
                              <Plus className="h-3 w-3" />
                              Add
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* GitHub Commits */}
                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <GitCommit className="h-3.5 w-3.5 text-emerald-400" />
                        GitHub Commits → Daily Worklog
                      </h3>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="owner/repo"
                          value={ghRepo}
                          onChange={(e) => setGhRepo(e.target.value)}
                          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy || !ghRepo.trim()}
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            try {
                              const res = await fetch(
                                `/api/integrations/smart?mode=github_suggestions&date=${today}&repo=${encodeURIComponent(
                                  ghRepo.trim()
                                )}`
                              );
                              const json = await res.json();
                              if (!res.ok) throw new Error(json.error);
                              setGhSuggestions(json.suggestions ?? []);
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : "GitHub failed"
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          Fetch Commits
                        </button>
                      </div>
                    </div>
                    {ghSuggestions.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                      >
                        <span className="truncate">
                          <span className="font-mono text-[11px] text-emerald-400">
                            {g.id}
                          </span>{" "}
                          {g.task}{" "}
                          {g.ticket && (
                            <span className="text-sky-400">({g.ticket})</span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => addDailyTask(g.task, g.ticket, g.minutes)}
                          className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] text-white"
                        >
                          Add 30m
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Biometric CSV Import */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4 text-xs">
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        Biometric / Badge Punch CSV Import
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Upload a CSV with Date, Check In, Check Out columns to auto-fill attendance times.
                      </div>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500">
                      <Upload className="h-3.5 w-3.5" />
                      Import Punches CSV
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        className="hidden"
                        onChange={handleBiometricCsv}
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* TAB 2: BUNDLES & SPLIT HOURS */}
              {tab === "bundles" && prod && (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <div className="space-y-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      Reusable Task Bundles (Snippets)
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Bundle Name (e.g. Release Day)"
                        value={bundleName}
                        onChange={(e) => setBundleName(e.target.value)}
                        className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Task Description"
                        value={bundleTask}
                        onChange={(e) => setBundleTask(e.target.value)}
                        className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Ticket (optional)"
                        value={bundleTicket}
                        onChange={(e) => setBundleTicket(e.target.value)}
                        className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        placeholder="Minutes"
                        value={bundleMinutes}
                        onChange={(e) => setBundleMinutes(Number(e.target.value))}
                        className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy || !bundleName.trim() || !bundleTask.trim()}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await fetch("/api/productivity", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              mode: "save_bundle",
                              name: bundleName.trim(),
                              items: [
                                {
                                  task: bundleTask.trim(),
                                  ticket: bundleTicket.trim(),
                                  minutes: bundleMinutes,
                                },
                              ],
                            }),
                          });
                          setBundleName("");
                          setBundleTask("");
                          setBundleTicket("");
                          await fetchHub();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      Save Bundle
                    </button>

                    <div className="space-y-2 pt-2">
                      {prod.taskBundles.map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-[var(--text-primary)]">
                              {b.name}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {b.items.map((i) => i.task).join(", ")}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                setBusy(true);
                                try {
                                  await fetch("/api/productivity", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      mode: "apply_bundle",
                                      id: b.id,
                                      date: today,
                                    }),
                                  });
                                  setBanner(`Applied bundle "${b.name}" to ${today}.`);
                                  await onDataChanged();
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] text-white"
                            >
                              Drop Today
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch("/api/productivity", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    mode: "delete_bundle",
                                    id: b.id,
                                  }),
                                });
                                await fetchHub();
                              }}
                              className="text-[var(--text-muted)] hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Split Remaining Hours */}
                  <div className="space-y-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      <Scissors className="h-3.5 w-3.5 text-sky-400" />
                      Split Remaining Hours Across Tickets
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Enter comma-separated tickets or tasks and total minutes to distribute evenly into {today}&apos;s Daily Worklog.
                    </p>
                    <input
                      type="number"
                      value={splitMinutes}
                      onChange={(e) => setSplitMinutes(Number(e.target.value))}
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                      placeholder="Total minutes (e.g. 480 for 8h)"
                    />
                    <textarea
                      rows={3}
                      value={splitTickets}
                      onChange={(e) => setSplitTickets(e.target.value)}
                      placeholder="PROJ-101, PROJ-102, Code Reviews"
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy || !splitTickets.trim() || splitMinutes <= 0}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const items = splitTickets
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .map((s) => ({ task: s, ticket: s }));
                          await fetch("/api/productivity", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              mode: "split_hours",
                              date: today,
                              totalMinutes: splitMinutes,
                              items,
                            }),
                          });
                          setSplitTickets("");
                          setBanner(
                            `Split ${splitMinutes}m across ${items.length} task(s).`
                          );
                          await onDataChanged();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      Split &amp; Log to Today
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 3: FORECASTING & YEAR IN REVIEW */}
              {tab === "forecast" && prod && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[
                      { label: "WFO Days (YTD)", val: prod.yearInReview.wfo },
                      { label: "WFH Days (YTD)", val: prod.yearInReview.wfh },
                      { label: "Leaves Used", val: prod.yearInReview.leaves },
                      { label: "Hours Logged", val: `${prod.yearInReview.totalHoursLogged}h` },
                      { label: "Logging Streak", val: `${prod.consistencyStreak}d`, icon: Flame },
                    ].map((c) => (
                      <div
                        key={c.label}
                        className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3"
                      >
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {c.label}
                        </div>
                        <div className="mt-1 text-lg font-bold text-[var(--text-primary)]">
                          {c.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {prod.allowanceSummary && (
                    <div className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                      <div className="flex items-center gap-2.5">
                        <Wallet className="h-5 w-5 text-emerald-400" />
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">
                            Active Cycle Allowance Estimate
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {prod.allowanceSummary.wfoDays} WFO ×{" "}
                            {prod.allowanceSummary.currency}{" "}
                            {prod.allowanceSummary.wfoRate} + WFH Stipend{" "}
                            {prod.allowanceSummary.currency}{" "}
                            {prod.allowanceSummary.wfhStipend}
                          </div>
                        </div>
                      </div>
                      <div className="text-lg font-bold text-emerald-400">
                        {prod.allowanceSummary.currency}{" "}
                        {prod.allowanceSummary.totalAllowance.toLocaleString()}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                      <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Expiring CO+ Credits (Next 30 Days)
                      </h4>
                      {prod.expiringCompOffs.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)]">
                          No CO+ credits expiring soon.
                        </p>
                      ) : (
                        <div className="space-y-1.5 text-xs">
                          {prod.expiringCompOffs.map((c) => (
                            <div
                              key={c.earnedOn}
                              className="flex justify-between rounded-lg bg-[var(--bg-card)] px-3 py-1.5"
                            >
                              <span>Earned {c.earnedOn}</span>
                              <span className="font-semibold text-amber-400">
                                Expires {c.expiresOn} ({c.daysLeft}d left)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                      <h4 className="mb-2 text-xs font-semibold text-rose-400">
                        Blocker Radar (Repeatedly Postponed/Todo Tasks)
                      </h4>
                      {prod.blockerRadar.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)]">
                          No recurring postponed tasks detected.
                        </p>
                      ) : (
                        <div className="space-y-1.5 text-xs">
                          {prod.blockerRadar.map((b) => (
                            <div
                              key={b.task}
                              className="flex justify-between rounded-lg bg-[var(--bg-card)] px-3 py-1.5"
                            >
                              <span className="truncate">{b.task}</span>
                              <span className="shrink-0 text-rose-400">
                                {b.count}×
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: ORG POLICY HANDBOOK */}
              {tab === "handbook" && (
                <div className="space-y-4">
                  {leaveTypes.length > 0 && (
                    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
                      <h3 className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                        Organization Leave Quotas
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {leaveTypes.map((lt) => (
                          <div
                            key={lt.id}
                            className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                          >
                            <div className="font-semibold">{lt.name}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              Quota: {lt.annual_quota}/yr · Carry-forward:{" "}
                              {lt.carry_forward_cap}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {policies.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--border-main)] p-8 text-center text-xs text-[var(--text-muted)]">
                      No organization policies published yet. Admins can add policies in Admin Dashboard → Enterprise.
                    </div>
                  ) : (
                    policies.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4"
                      >
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                            {p.title}
                          </h4>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            Updated by {p.updated_by}
                          </span>
                        </div>
                        <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                          {p.content_md}
                        </pre>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
