"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  Check,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Send,
  Users,
  X,
  XCircle,
} from "lucide-react";
import type { CalendarStatus } from "@/lib/calendar";

interface AvailabilityMember {
  id: string;
  name: string;
  email: string;
  deptId: string | null;
  deptName: string;
  todayStatus: string;
  statuses: Record<string, string>;
}

interface LeaveRequestRow {
  id: number;
  start_date: string;
  end_date: string;
  status_type: string;
  reason: string;
  handover_note: string;
  approval_status: "pending" | "approved" | "rejected";
  escalation_level: number;
  reviewer_note: string;
  user_name?: string;
  user_email?: string;
  dept_name?: string;
  created_at: string;
}

interface TeamWorkspaceModalProps {
  open: boolean;
  orgName: string | null;
  onClose: () => void;
  onCalendarUpdated: () => Promise<void>;
}

const STATUS_PILL: Record<string, string> = {
  WFO: "bg-sky-500/15 text-sky-400 border-sky-500/30",
  WFH: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  Leave: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  HD: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  "CO+": "bg-teal-500/15 text-teal-400 border-teal-500/30",
  "CO-": "bg-orange-500/15 text-orange-400 border-orange-500/30",
  Holiday: "bg-purple-500/15 text-purple-400 border-purple-500/30",
  WO: "bg-slate-500/15 text-slate-400 border-slate-500/30",
};

export function TeamWorkspaceModal({
  open,
  orgName,
  onClose,
  onCalendarUpdated,
}: TeamWorkspaceModalProps) {
  const [tab, setTab] = useState<"availability" | "approvals">("availability");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [dates, setDates] = useState<string[]>([]);
  const [members, setMembers] = useState<AvailabilityMember[]>([]);
  const [deptFilter, setDeptFilter] = useState("");

  const [canApprove, setCanApprove] = useState(false);
  const [myRequests, setMyRequests] = useState<LeaveRequestRow[]>([]);
  const [pendingForMe, setPendingForMe] = useState<LeaveRequestRow[]>([]);

  const [reqStart, setReqStart] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [reqEnd, setReqEnd] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [reqType, setReqType] = useState<CalendarStatus>("Leave");
  const [reqReason, setReqReason] = useState("");
  const [reqHandover, setReqHandover] = useState("");

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [availRes, appRes] = await Promise.all([
        fetch("/api/team/availability", { cache: "no-store" }),
        fetch("/api/approvals", { cache: "no-store" }),
      ]);
      const availJson = await availRes.json();
      const appJson = await appRes.json();
      if (availRes.ok) {
        setDates(availJson.dates ?? []);
        setMembers(availJson.members ?? []);
      }
      if (appRes.ok) {
        setCanApprove(Boolean(appJson.canApprove));
        setMyRequests(appJson.myRequests ?? []);
        setPendingForMe(appJson.pendingForMe ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load team data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      fetchAll();
    }
  }, [open, fetchAll]);

  if (!open) return null;

  const uniqueDepts = Array.from(new Set(members.map((m) => m.deptName)));
  const visibleMembers = deptFilter
    ? members.filter((m) => m.deptName === deptFilter)
    : members;

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "submit",
          startDate: reqStart,
          endDate: reqEnd,
          statusType: reqType,
          reason: reqReason,
          handoverNote: reqHandover,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to submit request");
      setReqReason("");
      setReqHandover("");
      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit request");
    } finally {
      setBusy(false);
    }
  };

  const reviewRequest = async (id: number, action: "approve" | "reject") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "review", id, action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to review request");
      await fetchAll();
      await onCalendarUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to review request");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="animate-pa-pop flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-main)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Team Availability &amp; Approvals
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {orgName
                  ? `${orgName} · ${members.length} member(s)`
                  : "Join an Organization in Settings to see teammates."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {orgName && (
              <a
                href="/api/team/availability?format=ics"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                title="Download .ics Team Leave & Holiday Feed"
              >
                <Download className="h-3.5 w-3.5 text-sky-400" />
                .ics Feed
              </a>
            )}
            <button
              type="button"
              onClick={fetchAll}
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

        <div className="flex gap-1 border-b border-[var(--border-main)] bg-[var(--bg-subtle)] px-5 py-2 text-xs">
          <button
            type="button"
            onClick={() => setTab("availability")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
              tab === "availability"
                ? "bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/40"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            Who&apos;s In Today
          </button>
          <button
            type="button"
            onClick={() => setTab("approvals")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
              tab === "approvals"
                ? "bg-indigo-500/20 text-indigo-400 ring-1 ring-indigo-500/40"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Requests &amp; Approvals
            {pendingForMe.length > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                {pendingForMe.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-400">
              {error}
            </div>
          )}

          {loading && members.length === 0 ? (
            <div className="flex h-44 items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading team workspace...
            </div>
          ) : tab === "availability" ? (
            <div className="space-y-4">
              {uniqueDepts.length > 1 && (
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setDeptFilter("")}
                    className={`rounded-full px-3 py-1 ${
                      !deptFilter
                        ? "bg-sky-500/20 text-sky-400"
                        : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                    }`}
                  >
                    All Departments
                  </button>
                  {uniqueDepts.map((dn) => (
                    <button
                      key={dn}
                      type="button"
                      onClick={() => setDeptFilter(dn)}
                      className={`rounded-full px-3 py-1 ${
                        deptFilter === dn
                          ? "bg-sky-500/20 text-sky-400"
                          : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      {dn}
                    </button>
                  ))}
                </div>
              )}

              {visibleMembers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-main)] p-8 text-center text-xs text-[var(--text-muted)]">
                  No organization members to display.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-3.5 py-2.5">Member</th>
                        <th className="px-3.5 py-2.5">Department</th>
                        {dates.map((d) => (
                          <th key={d} className="px-3 py-2.5 text-center font-mono">
                            {d.slice(5)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-main)]">
                      {visibleMembers.map((m) => (
                        <tr key={m.id} className="hover:bg-[var(--bg-hover)]">
                          <td className="px-3.5 py-2.5">
                            <div className="font-medium text-[var(--text-primary)]">
                              {m.name}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {m.email}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-secondary)]">
                            {m.deptName}
                          </td>
                          {dates.map((d) => {
                            const st = m.statuses[d] || "WFO";
                            return (
                              <td key={d} className="px-3 py-2.5 text-center">
                                <span
                                  className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                                    STATUS_PILL[st] ?? ""
                                  }`}
                                >
                                  {st}
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {/* Submit Request Form */}
              <form
                onSubmit={submitRequest}
                className="space-y-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4"
              >
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Request Leave, WFH, Half Day or Comp-Off
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                  <select
                    value={reqType}
                    onChange={(e) => setReqType(e.target.value as CalendarStatus)}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  >
                    <option value="Leave">Leave</option>
                    <option value="WFH">WFH</option>
                    <option value="HD">Half Day (HD)</option>
                    <option value="CO-">Comp-Off Use (CO-)</option>
                  </select>
                  <input
                    type="date"
                    required
                    value={reqStart}
                    onChange={(e) => setReqStart(e.target.value)}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  />
                  <input
                    type="date"
                    required
                    value={reqEnd}
                    onChange={(e) => setReqEnd(e.target.value)}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Reason (optional)"
                    value={reqReason}
                    onChange={(e) => setReqReason(e.target.value)}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Handover note / backup contact (recommended for 2+ days)"
                    value={reqHandover}
                    onChange={(e) => setReqHandover(e.target.value)}
                    className="flex-1 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Submit Request
                  </button>
                </div>
              </form>

              {/* Manager / Admin Approvals Queue */}
              {canApprove && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    Pending Team Approvals ({pendingForMe.length})
                  </h3>
                  {pendingForMe.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--border-main)] p-4 text-center text-xs text-[var(--text-muted)]">
                      No pending requests waiting for your review.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {pendingForMe.map((r) => (
                        <div
                          key={r.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-[var(--text-primary)]">
                              {r.user_name || r.user_email} ·{" "}
                              <span className="text-indigo-400">
                                {r.status_type}
                              </span>{" "}
                              ({r.start_date} → {r.end_date})
                              {r.escalation_level > 1 && (
                                <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-400">
                                  Escalated (&gt;2d)
                                </span>
                              )}
                            </div>
                            {(r.reason || r.handover_note) && (
                              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                                {r.reason}
                                {r.handover_note
                                  ? ` · Handover: ${r.handover_note}`
                                  : ""}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => reviewRequest(r.id, "approve")}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => reviewRequest(r.id, "reject")}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* My Requests */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  My Submitted Requests ({myRequests.length})
                </h3>
                {myRequests.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-main)] p-4 text-center text-xs text-[var(--text-muted)]">
                    You haven&apos;t submitted any requests yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {myRequests.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-[var(--text-primary)]">
                            {r.status_type}
                          </span>{" "}
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            {r.start_date} → {r.end_date}
                          </span>
                          {r.reason && (
                            <span className="ml-2 text-[11px] text-[var(--text-secondary)]">
                              — {r.reason}
                            </span>
                          )}
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            r.approval_status === "approved"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : r.approval_status === "rejected"
                              ? "bg-rose-500/15 text-rose-400"
                              : "bg-amber-500/15 text-amber-400"
                          }`}
                        >
                          {r.approval_status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
