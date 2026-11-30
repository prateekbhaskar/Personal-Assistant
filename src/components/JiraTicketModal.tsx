"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Clock,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import type { JiraIssueDetails } from "@/lib/jira";
import { getJiraStatusBadgeClass } from "@/lib/jira-ui";

interface Props {
  ticketKey: string | null;
  today: string;
  onClose: () => void;
  onUpdated?: () => void;
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatShortDateTime(iso: string): string {
  if (!iso) return "";
  const datePart = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return iso;
  const [y, m, d] = datePart.split("-").map(Number);
  const timePart = iso.length >= 16 ? iso.slice(11, 16) : "";
  return `${d} ${SHORT_MONTHS[m - 1] ?? m} ${y}${timePart ? ` ${timePart}` : ""}`;
}

export default function JiraTicketModal({
  ticketKey,
  today,
  onClose,
  onUpdated,
}: Props) {
  const [issue, setIssue] = useState<JiraIssueDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Editable fields
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [priorityName, setPriorityName] = useState("");
  const [assigneeAccountId, setAssigneeAccountId] = useState("");
  const [labelsText, setLabelsText] = useState("");
  const [originalEstimate, setOriginalEstimate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [selectedTransitionId, setSelectedTransitionId] = useState("");

  // Activity tabs
  const [activityTab, setActivityTab] = useState<"worklog" | "comments">(
    "worklog"
  );
  const [wlDate, setWlDate] = useState(today);
  const [wlDuration, setWlDuration] = useState("1h");
  const [wlComment, setWlComment] = useState("");
  const [wlAlsoLocal, setWlAlsoLocal] = useState(true);
  const [commentText, setCommentText] = useState("");
  const [submittingActivity, setSubmittingActivity] = useState(false);

  const syncFormFromIssue = useCallback((data: JiraIssueDetails) => {
    setSummary(data.summary);
    setDescription(data.description);
    setPriorityName(data.priority);
    setAssigneeAccountId(data.assigneeAccountId);
    setLabelsText(data.labels.join(", "));
    setOriginalEstimate(data.originalEstimate);
    setStartDate(data.startDate);
    setDueDate(data.dueDate);
    setSelectedTransitionId("");
  }, []);

  const loadIssue = useCallback(
    async (key: string) => {
      setLoading(true);
      setBanner(null);
      try {
        const res = await fetch(
          `/api/jira/issue?key=${encodeURIComponent(key)}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (!res.ok) {
          setBanner({
            type: "err",
            text: json.error || `Failed to load ${key}`,
          });
          setIssue(null);
          return;
        }
        setIssue(json.issue);
        syncFormFromIssue(json.issue);
      } finally {
        setLoading(false);
      }
    },
    [syncFormFromIssue]
  );

  useEffect(() => {
    if (ticketKey) {
      setWlDate(today);
      loadIssue(ticketKey);
    } else {
      setIssue(null);
      setBanner(null);
    }
  }, [ticketKey, today, loadIssue]);

  useEffect(() => {
    if (!ticketKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ticketKey, onClose]);

  if (!ticketKey) return null;

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issue) return;
    setSaving(true);
    setBanner(null);
    try {
      const transition = issue.transitions.find(
        (t) => t.id === selectedTransitionId
      );
      const res = await fetch("/api/jira/issue", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketKey: issue.key,
          summary: summary.trim(),
          description,
          priorityName: priorityName || undefined,
          assigneeAccountId: assigneeAccountId || null,
          labels: labelsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          originalEstimate: originalEstimate.trim() || undefined,
          startDate: startDate || null,
          dueDate: dueDate || null,
          transitionId: transition?.id,
          newStatusName: transition?.toStatus,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to update ticket",
        });
        return;
      }
      setIssue(json.issue);
      syncFormFromIssue(json.issue);
      setBanner({ type: "ok", text: `Updated ${issue.key} in Jira.` });
      onUpdated?.();
    } finally {
      setSaving(false);
    }
  };

  const handleLogWork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issue) return;
    setSubmittingActivity(true);
    setBanner(null);
    try {
      const res = await fetch("/api/jira/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "worklog",
          ticketKey: issue.key,
          date: wlDate,
          duration: wlDuration,
          comment: wlComment,
          alsoLocal: wlAlsoLocal,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to log work",
        });
        return;
      }
      setWlComment("");
      setBanner({
        type: "ok",
        text: `Logged ${wlDuration} on ${issue.key}${wlAlsoLocal ? " (Jira + Local)" : ""}.`,
      });
      await loadIssue(issue.key);
      onUpdated?.();
    } finally {
      setSubmittingActivity(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issue || !commentText.trim()) return;
    setSubmittingActivity(true);
    setBanner(null);
    try {
      const res = await fetch("/api/jira/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "comment",
          ticketKey: issue.key,
          comment: commentText.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to post comment",
        });
        return;
      }
      setCommentText("");
      setBanner({ type: "ok", text: `Comment posted on ${issue.key}.` });
      await loadIssue(issue.key);
    } finally {
      setSubmittingActivity(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-main)] bg-[var(--bg-subtle)] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-sky-500/15 px-2.5 py-1 text-xs font-bold text-sky-500">
              {ticketKey}
            </span>
            {issue?.issueType && (
              <span className="rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                {issue.issueType}
              </span>
            )}
            {issue?.status && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getJiraStatusBadgeClass(
                  issue.status
                )}`}
              >
                {issue.status}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadIssue(ticketKey)}
              disabled={loading}
              title="Refresh from Jira"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
            {issue?.url && (
              <a
                href={issue.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
              >
                Visit in Jira
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {banner && (
            <div
              className={`flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs ${
                banner.type === "ok"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-500"
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="font-semibold"
              >
                ×
              </button>
            </div>
          )}

          {loading && !issue && (
            <div className="py-12 text-center text-xs text-[var(--text-muted)]">
              Loading {ticketKey} details from Jira...
            </div>
          )}

          {issue && (
            <>
              <form onSubmit={handleSaveDetails} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                    Summary
                  </label>
                  <input
                    type="text"
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    required
                    className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] outline-none focus:border-sky-500"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      Status (Transition)
                    </label>
                    <select
                      value={selectedTransitionId}
                      onChange={(e) => setSelectedTransitionId(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="">{issue.status} (current)</option>
                      {issue.transitions.map((t) => (
                        <option key={t.id} value={t.id}>
                          → {t.name}
                          {t.toStatus !== t.name ? ` (${t.toStatus})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      Priority
                    </label>
                    <select
                      value={priorityName}
                      onChange={(e) => setPriorityName(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="">Unset</option>
                      {issue.priorities.map((p) => (
                        <option key={p.id} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      Assignee
                    </label>
                    <select
                      value={assigneeAccountId}
                      onChange={(e) => setAssigneeAccountId(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="">Unassigned</option>
                      {issue.assignableUsers.map((u) => (
                        <option key={u.accountId} value={u.accountId}>
                          {u.displayName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      Original Estimate
                    </label>
                    <input
                      type="text"
                      value={originalEstimate}
                      onChange={(e) => setOriginalEstimate(e.target.value)}
                      placeholder="e.g. 4h, 1d 2h"
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      Due Date
                    </label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      Labels (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={labelsText}
                      onChange={(e) => setLabelsText(e.target.value)}
                      placeholder="backend, bugfix..."
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-muted)]">
                  <span>
                    Reporter:{" "}
                    <strong className="text-[var(--text-primary)]">
                      {issue.reporterName || "—"}
                    </strong>
                  </span>
                  <span>
                    Logged:{" "}
                    <strong className="text-sky-500">
                      {issue.timeSpent || "0m"}
                    </strong>
                  </span>
                  <span>
                    Remaining:{" "}
                    <strong className="text-[var(--text-primary)]">
                      {issue.remainingEstimate || "—"}
                    </strong>
                  </span>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                    Description
                  </label>
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Add ticket description..."
                    className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-sky-500"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Updated: {formatShortDateTime(issue.updated)}
                  </span>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? "Saving..." : "Save Ticket Details"}
                  </button>
                </div>
              </form>

              {/* Worklogs & Comments Section */}
              <div className="border-t border-[var(--border-main)] pt-4">
                <div className="mb-3 inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setActivityTab("worklog")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                      activityTab === "worklog"
                        ? "bg-sky-500/20 text-sky-500"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    Worklogs ({issue.worklogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityTab("comments")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${
                      activityTab === "comments"
                        ? "bg-sky-500/20 text-sky-500"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Comments ({issue.comments.length})
                  </button>
                </div>

                {activityTab === "worklog" && (
                  <div className="space-y-3">
                    <form
                      onSubmit={handleLogWork}
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3 text-xs"
                    >
                      <input
                        type="date"
                        value={wlDate}
                        onChange={(e) => setWlDate(e.target.value)}
                        className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
                      />
                      <input
                        type="text"
                        value={wlDuration}
                        onChange={(e) => setWlDuration(e.target.value)}
                        placeholder="30m, 1h"
                        className="w-20 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
                      />
                      <input
                        type="text"
                        value={wlComment}
                        onChange={(e) => setWlComment(e.target.value)}
                        placeholder="Worklog comment..."
                        className="min-w-[180px] flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
                      />
                      <label className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={wlAlsoLocal}
                          onChange={(e) => setWlAlsoLocal(e.target.checked)}
                        />
                        Also log locally
                      </label>
                      <button
                        type="submit"
                        disabled={submittingActivity}
                        className="rounded-lg bg-sky-500 px-3 py-1 font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
                      >
                        Log Time
                      </button>
                    </form>

                    <div className="max-h-48 space-y-1.5 overflow-y-auto">
                      {issue.worklogs.map((w) => (
                        <div
                          key={w.id}
                          className="flex items-center justify-between rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {w.author}
                            </span>{" "}
                            <span className="text-[var(--text-muted)]">
                              • {formatShortDateTime(w.started)}
                            </span>
                            {w.comment && (
                              <div className="truncate text-[11px] text-[var(--text-secondary)]">
                                {w.comment}
                              </div>
                            )}
                          </div>
                          <span className="ml-2 shrink-0 rounded bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-500">
                            {w.timeSpent || `${w.minutes}m`}
                          </span>
                        </div>
                      ))}
                      {issue.worklogs.length === 0 && (
                        <div className="py-3 text-center text-xs text-[var(--text-muted)]">
                          No worklogs on this ticket yet.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activityTab === "comments" && (
                  <div className="space-y-3">
                    <form
                      onSubmit={handleAddComment}
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3 text-xs"
                    >
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="Write a comment on this ticket..."
                        className="min-w-[220px] flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                      <button
                        type="submit"
                        disabled={submittingActivity || !commentText.trim()}
                        className="rounded-lg bg-sky-500 px-3 py-1.5 font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
                      >
                        Post Comment
                      </button>
                    </form>

                    <div className="max-h-52 space-y-2 overflow-y-auto">
                      {issue.comments.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                        >
                          <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {c.author}
                            </span>
                            <span>{formatShortDateTime(c.created)}</span>
                          </div>
                          <div className="whitespace-pre-wrap text-[var(--text-secondary)]">
                            {c.body}
                          </div>
                        </div>
                      ))}
                      {issue.comments.length === 0 && (
                        <div className="py-3 text-center text-xs text-[var(--text-muted)]">
                          No comments on this ticket yet.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
