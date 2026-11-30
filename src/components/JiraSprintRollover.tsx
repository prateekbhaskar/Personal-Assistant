"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Plus,
  RefreshCw,
  Send,
} from "lucide-react";
import type { CalendarStatus } from "@/lib/calendar";
import type { JiraCachedTicket } from "@/lib/jira";
import { getJiraStatusBadgeClass } from "@/lib/jira-ui";
import { formatMinutes } from "@/lib/worklogs";

interface SprintTicketRow extends JiraCachedTicket {
  isClosed: boolean;
  pendingWorklogs: Array<{
    id: number;
    date: string;
    minutes: number;
    remarks: string;
  }>;
  pendingMinutes: number;
  localTotalMinutes: number;
  jiraTotalMinutes: number;
  transitions: Array<{ id: string; name: string; toStatus: string }>;
}

interface PreviewTicket {
  id: string;
  enabled: boolean;
  summary: string;
  issueType: string;
  estimate: string;
  formula: string;
  templateKey?: string;
}

interface Props {
  today: string;
  currentUser: string;
  calendarStatusByDate: Map<string, CalendarStatus>;
  dayMetaByDate: Map<string, { sprint?: number }>;
  onSelectTicket: (ticketKey: string) => void;
  onTicketsChanged: () => void;
}

function getDowUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function enumerateDates(startIso: string, endIso: string): string[] {
  if (!startIso || !endIso || startIso > endIso) return [];
  const out: string[] = [];
  let cur = startIso;
  for (let i = 0; i < 45; i++) {
    out.push(cur);
    if (cur === endIso) break;
    cur = addDaysIso(cur, 1);
  }
  return out;
}

function formatJiraEstimate(totalMinutes: number): string {
  if (totalMinutes <= 0) return "0m";
  const rounded = Math.round(totalMinutes / 5) * 5;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "PB";
  return parts.map((p) => p[0].toUpperCase()).join("");
}

function isTerminalTransitionTarget(name: string): boolean {
  const s = name.trim().toLowerCase();
  return /\b(done|closed|complete|completed|resolved|adhoc done|released|live|prod|deployed)\b/.test(
    s
  );
}

function pickDefaultCloseTransition(
  transitions: Array<{ id: string; name: string; toStatus?: string }>,
  issueType: string
): string {
  if (transitions.length === 0) return "";
  const isAdhoc = issueType.toLowerCase().includes("adhoc");
  const preferredOrder = isAdhoc
    ? ["adhoc done", "done", "closed", "complete", "resolved"]
    : ["done", "closed", "complete", "resolved", "adhoc done"];
  for (const target of preferredOrder) {
    const match = transitions.find((t) => {
      const n = t.name.toLowerCase();
      const dest = (t.toStatus ?? "").toLowerCase();
      return dest.includes(target) || n.includes(target);
    });
    if (match) return match.id;
  }
  return "";
}

export default function JiraSprintRollover({
  today,
  currentUser,
  calendarStatusByDate,
  dayMetaByDate,
  onSelectTicket,
  onTicketsChanged,
}: Props) {
  const detectedCurrentSprint = useMemo(() => {
    const s = dayMetaByDate.get(today)?.sprint;
    return s !== undefined ? String(s) : "149";
  }, [dayMetaByDate, today]);

  // Step 1: Close old sprint
  const [oldSprint, setOldSprint] = useState(detectedCurrentSprint);
  const [oldTickets, setOldTickets] = useState<SprintTicketRow[]>([]);
  const [loadingOld, setLoadingOld] = useState(false);
  const [selectedCloseKeys, setSelectedCloseKeys] = useState<Set<string>>(
    new Set()
  );
  const [transitionByKey, setTransitionByKey] = useState<
    Record<string, string>
  >({});
  const [closing, setClosing] = useState(false);

  // Step 2: Create new sprint tickets
  const [newSprint, setNewSprint] = useState(() =>
    String(Number(detectedCurrentSprint || 149) + 1)
  );
  const [initials, setInitials] = useState(() => deriveInitials(currentUser));

  useEffect(() => {
    if (currentUser) setInitials(deriveInitials(currentUser));
  }, [currentUser]);

  // Compute default start/end dates for newSprint from dayMetaByDate
  const defaultNewDates = useMemo(() => {
    const targetNum = Number(newSprint);
    const datesForSprint: string[] = [];
    for (const [dIso, meta] of dayMetaByDate.entries()) {
      if (meta.sprint === targetNum) datesForSprint.push(dIso);
    }
    datesForSprint.sort();
    if (datesForSprint.length >= 2) {
      return {
        start: datesForSprint[0],
        end: datesForSprint[datesForSprint.length - 1],
      };
    }
    // Fallback: next Tuesday after today
    const dow = getDowUtc(today);
    const daysUntilTue = (2 - dow + 7) % 7 || 7;
    const start = addDaysIso(today, daysUntilTue);
    return { start, end: addDaysIso(start, 13) };
  }, [dayMetaByDate, newSprint, today]);

  const [startDate, setStartDate] = useState(defaultNewDates.start);
  const [endDate, setEndDate] = useState(defaultNewDates.end);
  const [holidayDatesText, setHolidayDatesText] = useState("");
  const [plannedLeaveDays, setPlannedLeaveDays] = useState(0);

  // Auto-populate holidays & planned leaves from Attendance Calendar when sprint dates change
  useEffect(() => {
    setStartDate(defaultNewDates.start);
    setEndDate(defaultNewDates.end);
  }, [defaultNewDates.start, defaultNewDates.end]);

  useEffect(() => {
    const range = enumerateDates(startDate, endDate);
    const holidays: string[] = [];
    let leaves = 0;
    for (const dIso of range) {
      const st = calendarStatusByDate.get(dIso);
      const dow = getDowUtc(dIso);
      const isWeekday = dow >= 1 && dow <= 5;
      if (st === "Holiday") holidays.push(dIso);
      if (st === "Leave" && isWeekday) leaves++;
    }
    setHolidayDatesText(holidays.join(", "));
    setPlannedLeaveDays(leaves);
  }, [startDate, endDate, calendarStatusByDate]);

  const [banner, setBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadOldSprintTickets = useCallback(async (sprintNum: string) => {
    if (!sprintNum.trim()) return;
    setLoadingOld(true);
    try {
      const res = await fetch(
        `/api/jira/sprint?sprint=${encodeURIComponent(sprintNum.trim())}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to load sprint tickets",
        });
        return;
      }
      const list: SprintTicketRow[] = json.tickets ?? [];
      setOldTickets(list);
      const nextSelected = new Set<string>();
      const nextTrans: Record<string, string> = {};
      for (const t of list) {
        if (!t.isClosed) {
          const defaultTid = pickDefaultCloseTransition(
            t.transitions,
            t.issue_type
          );
          nextTrans[t.ticket_key] = defaultTid;
          if (defaultTid) {
            nextSelected.add(t.ticket_key);
          }
        }
      }
      setSelectedCloseKeys(nextSelected);
      setTransitionByKey(nextTrans);
    } finally {
      setLoadingOld(false);
    }
  }, []);

  useEffect(() => {
    loadOldSprintTickets(oldSprint);
  }, [loadOldSprintTickets, oldSprint]);

  const handleCloseOldTickets = async (pushPendingFirst: boolean) => {
    const items = oldTickets
      .filter((t) => selectedCloseKeys.has(t.ticket_key) && !t.isClosed)
      .map((t) => {
        const tid = transitionByKey[t.ticket_key];
        const tr = t.transitions.find((x) => x.id === tid);
        return {
          ticketKey: t.ticket_key,
          transitionId: tid,
          newStatusName: tr?.toStatus || tr?.name || "Done",
        };
      })
      .filter((x) => Boolean(x.transitionId));

    if (items.length === 0) {
      setBanner({
        type: "err",
        text: "Select at least one open ticket with a valid closing transition.",
      });
      return;
    }

    setClosing(true);
    setBanner(null);
    try {
      const res = await fetch("/api/jira/sprint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "close_tickets",
          items,
          pushPendingFirst,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to close sprint tickets",
        });
        return;
      }
      const errSuffix =
        Array.isArray(json.errors) && json.errors.length > 0
          ? ` Warnings: ${json.errors.join(" | ")}`
          : "";
      setBanner({
        type: json.errors?.length ? "err" : "ok",
        text: `Closed ${json.closedKeys?.length ?? 0} ticket(s)${
          json.pushedCount ? ` (pushed ${json.pushedCount} pending worklogs first)` : ""
        }.${errSuffix}`,
      });
      await loadOldSprintTickets(oldSprint);
      onTicketsChanged();
    } finally {
      setClosing(false);
    }
  };

  const handleStepTicket = async (
    ticketKey: string,
    transition: { id: string; name: string; toStatus: string }
  ) => {
    setClosing(true);
    setBanner(null);
    try {
      const res = await fetch("/api/jira/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "transition",
          ticketKey,
          transitionId: transition.id,
          newStatusName: transition.toStatus || transition.name,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || `Failed to move ${ticketKey}`,
        });
        return;
      }
      setBanner({
        type: "ok",
        text: `Moved ${ticketKey} → ${transition.toStatus || transition.name}.`,
      });
      await loadOldSprintTickets(oldSprint);
      onTicketsChanged();
    } finally {
      setClosing(false);
    }
  };

  // Effective working days calculation
  const estimationStats = useMemo(() => {
    const range = enumerateDates(startDate, endDate);
    const weekdays = range.filter((d) => {
      const dow = getDowUtc(d);
      return dow >= 1 && dow <= 5;
    });
    const weekdaySet = new Set(weekdays);

    const parsedHolidays = Array.from(
      new Set(
        holidayDatesText
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))
      )
    );
    const weekdayHolidays = parsedHolidays.filter((h) => weekdaySet.has(h));
    const weekendHolidays = parsedHolidays.filter(
      (h) => h >= startDate && h <= endDate && !weekdaySet.has(h)
    );

    const leaves = Math.max(0, Math.floor(plannedLeaveDays || 0));
    const effectiveWorkingDays = Math.max(
      1,
      weekdays.length - weekdayHolidays.length - leaves
    );

    return {
      totalWeekdays: weekdays.length,
      weekdayHolidays,
      weekendHolidays,
      leaves,
      effectiveWorkingDays,
    };
  }, [startDate, endDate, holidayDatesText, plannedLeaveDays]);

  const buildGeneratedTickets = useCallback((): PreviewTicket[] => {
    const tag = initials.trim().toUpperCase() || "PB";
    const sp = newSprint.trim() || "150";
    const ewd = estimationStats.effectiveWorkingDays;
    const leaves = estimationStats.leaves;

    const findTpl = (re: RegExp, fallbackType?: string) =>
      oldTickets.find((t) => re.test(t.summary))?.ticket_key ??
      (fallbackType
        ? oldTickets.find(
            (t) => t.issue_type.toLowerCase() === fallbackType.toLowerCase()
          )?.ticket_key
        : undefined);

    const list: PreviewTicket[] = [
      {
        id: "dsm",
        enabled: true,
        summary: `DSM[${tag}][${sp}]`,
        issueType: "Task",
        estimate: formatJiraEstimate(45 * ewd),
        formula: `45m × ${ewd}d`,
        templateKey: findTpl(/\bdsm\b/i, "Task"),
      },
      {
        id: "support",
        enabled: true,
        summary: `SUPPORT [${tag}][${sp}]`,
        issueType: "Task",
        estimate: formatJiraEstimate(10 * ewd),
        formula: `10m × ${ewd}d`,
        templateKey: findTpl(/\bsupport\b/i, "Task"),
      },
      {
        id: "monitoring",
        enabled: true,
        summary: `Monitoring [${tag}][${sp}]`,
        issueType: "Task",
        estimate: "1h",
        formula: "Fixed 1h",
        templateKey: findTpl(/\bmonitoring\b/i, "Task"),
      },
      {
        id: "release",
        enabled: true,
        summary: `RELEASE [${tag}][${sp}]`,
        issueType: "Task",
        estimate: "4h",
        formula: "Fixed 4h",
        templateKey: findTpl(/\brelease\b/i, "Task"),
      },
      {
        id: "meeting",
        enabled: true,
        summary: `Planned Meeting[${tag}][${sp}]`,
        issueType: "Task",
        estimate: "5h",
        formula: "Fixed 5h",
        templateKey: findTpl(/planned\s*meeting/i, "Task"),
      },
      {
        id: "adhoc",
        enabled: true,
        summary: `Adhocs [${tag}][${sp}]`,
        issueType: "Adhoc",
        estimate: "0m",
        formula: "No estimate (Adhoc)",
        templateKey: findTpl(/\badhoc/i, "Adhoc"),
      },
      {
        id: "unplanned_leave",
        enabled: true,
        summary: `Unplanned Leave[${tag}][${sp}]`,
        issueType: "Task",
        estimate: "0m",
        formula: "No estimate (reactive)",
        templateKey: findTpl(/unplanned\s*leave/i, "Task"),
      },
    ];

    if (leaves > 0) {
      list.push({
        id: "planned_leave",
        enabled: true,
        summary: `Planned Leave[${tag}][${sp}]`,
        issueType: "Task",
        estimate: `${8 * leaves}h`,
        formula: `8h × ${leaves}d`,
        templateKey: findTpl(/planned\s*leave|unplanned\s*leave/i, "Task"),
      });
    }

    return list;
  }, [initials, newSprint, estimationStats, oldTickets]);

  const [previewTickets, setPreviewTickets] = useState<PreviewTicket[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setPreviewTickets(buildGeneratedTickets());
  }, [buildGeneratedTickets]);

  const handleCreateNewTickets = async () => {
    const toCreate = previewTickets
      .filter((t) => t.enabled && t.summary.trim())
      .map((t) => ({
        summary: t.summary.trim(),
        issueType: t.issueType,
        originalEstimate: t.estimate.trim(),
        templateKey: t.templateKey,
      }));

    if (toCreate.length === 0) return;
    setCreating(true);
    setBanner(null);
    try {
      const res = await fetch("/api/jira/sprint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "create_sprint_tickets",
          tickets: toCreate,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to create sprint tickets",
        });
        return;
      }
      const createdKeys = (json.created ?? [])
        .map((c: { key: string }) => c.key)
        .join(", ");
      const errSuffix =
        Array.isArray(json.errors) && json.errors.length > 0
          ? ` Errors: ${json.errors.join(" | ")}`
          : "";
      setBanner({
        type: json.errors?.length ? "err" : "ok",
        text: `Created ${json.created?.length ?? 0} sprint ticket(s): ${createdKeys}.${errSuffix}`,
      });
      onTicketsChanged();
    } finally {
      setCreating(false);
    }
  };

  const totalPendingForSelected = oldTickets
    .filter((t) => selectedCloseKeys.has(t.ticket_key) && !t.isClosed)
    .reduce((sum, t) => sum + t.pendingMinutes, 0);

  return (
    <div className="space-y-5">
      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            banner.type === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
              : "border-rose-500/40 bg-rose-500/10 text-rose-500"
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="font-semibold">
            ×
          </button>
        </div>
      )}

      {/* SECTION 1: CLOSE OLD SPRINT TICKETS */}
      <section className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              1. Verify Worklogs & Close Old Sprint Tickets
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Checks local worklogs for unpushed entries before transitioning
              sprint tickets to Done / Closed.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-[var(--text-muted)]">
              Sprint #
            </label>
            <input
              type="text"
              value={oldSprint}
              onChange={(e) => setOldSprint(e.target.value)}
              className="w-20 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={() => loadOldSprintTickets(oldSprint)}
              disabled={loadingOld}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingOld ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>
        </div>

        <div className="mt-3 overflow-auto rounded-xl border border-[var(--border-main)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
              <tr>
                <th className="w-8 px-3 py-2"></th>
                <th className="px-3 py-2">Key</th>
                <th className="px-3 py-2">Summary</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Local vs Jira</th>
                <th className="px-3 py-2">Pending Push</th>
                <th className="px-3 py-2">Close Transition</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {oldTickets.map((t) => (
                <tr key={t.ticket_key} className="hover:bg-[var(--bg-hover)]">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      disabled={t.isClosed}
                      checked={selectedCloseKeys.has(t.ticket_key)}
                      onChange={(e) => {
                        const next = new Set(selectedCloseKeys);
                        if (e.target.checked) next.add(t.ticket_key);
                        else next.delete(t.ticket_key);
                        setSelectedCloseKeys(next);
                      }}
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-semibold text-sky-500">
                    <button
                      type="button"
                      onClick={() => onSelectTicket(t.ticket_key)}
                      className="inline-flex items-center gap-1 hover:underline"
                    >
                      {t.ticket_key}
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </td>
                  <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                    {t.summary}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getJiraStatusBadgeClass(
                        t.status
                      )}`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-[var(--text-secondary)]">
                    {formatMinutes(t.localTotalMinutes)} /{" "}
                    <span className="text-sky-500">
                      {formatMinutes(t.jiraTotalMinutes)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {t.pendingWorklogs.length > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-500">
                        <AlertTriangle className="h-3 w-3" />
                        {t.pendingWorklogs.length} ({formatMinutes(t.pendingMinutes)})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-500">
                        <CheckCircle2 className="h-3 w-3" />
                        Synced
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {t.isClosed ? (
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Already closed
                      </span>
                    ) : (
                      (() => {
                        const selectedTid = transitionByKey[t.ticket_key] ?? "";
                        const selectedTr = t.transitions.find(
                          (x) => x.id === selectedTid
                        );
                        const hasDirectClose = Boolean(
                          pickDefaultCloseTransition(t.transitions, t.issue_type)
                        );
                        return (
                          <div className="flex items-center gap-1.5">
                            <select
                              value={selectedTid}
                              onChange={(e) =>
                                setTransitionByKey((prev) => ({
                                  ...prev,
                                  [t.ticket_key]: e.target.value,
                                }))
                              }
                              className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                            >
                              {!hasDirectClose && (
                                <option value="">
                                  — No direct close (pick step) —
                                </option>
                              )}
                              {t.transitions.map((tr) => (
                                <option key={tr.id} value={tr.id}>
                                  {tr.toStatus && tr.toStatus !== tr.name
                                    ? `${tr.name} → ${tr.toStatus}`
                                    : tr.name}
                                </option>
                              ))}
                            </select>
                            {selectedTr &&
                              !isTerminalTransitionTarget(
                                selectedTr.toStatus || selectedTr.name
                              ) && (
                                <button
                                  type="button"
                                  disabled={closing}
                                  onClick={() =>
                                    handleStepTicket(t.ticket_key, selectedTr)
                                  }
                                  title={`Move ${t.ticket_key} to ${selectedTr.toStatus || selectedTr.name}`}
                                  className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-500 hover:bg-sky-500/25 disabled:opacity-40"
                                >
                                  Step →
                                </button>
                              )}
                          </div>
                        );
                      })()
                    )}
                  </td>
                </tr>
              ))}
              {oldTickets.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-6 text-center text-xs text-[var(--text-muted)]"
                  >
                    No cached tickets found matching [{oldSprint}].
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {oldTickets.some((t) => !t.isClosed) && (
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            {totalPendingForSelected > 0 ? (
              <button
                type="button"
                disabled={closing}
                onClick={() => handleCloseOldTickets(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-400 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {closing
                  ? "Pushing & Closing..."
                  : `Push Pending (${formatMinutes(
                      totalPendingForSelected
                    )}) & Close Selected`}
              </button>
            ) : (
              <button
                type="button"
                disabled={closing || selectedCloseKeys.size === 0}
                onClick={() => handleCloseOldTickets(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {closing
                  ? "Closing..."
                  : `Verify & Close Selected (${selectedCloseKeys.size})`}
              </button>
            )}
          </div>
        )}
      </section>

      {/* SECTION 2: CREATE NEW SPRINT TICKETS WITH AUTO-ESTIMATION */}
      <section className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              2. Create New Sprint Tickets (Auto-Estimation)
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Auto-prefilled from your Attendance Calendar holidays & leaves.
              Override any field before creating in Jira.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPreviewTickets(buildGeneratedTickets())}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Recalculate Estimates
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              New Sprint #
            </label>
            <input
              type="text"
              value={newSprint}
              onChange={(e) => setNewSprint(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              Initials Tag
            </label>
            <input
              type="text"
              value={initials}
              onChange={(e) => setInitials(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              Sprint Start (Tue)
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              Sprint End (Mon)
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              Planned Leave Days
            </label>
            <input
              type="number"
              min={0}
              max={10}
              value={plannedLeaveDays}
              onChange={(e) => setPlannedLeaveDays(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              Public Holidays in Sprint (YYYY-MM-DD, comma-separated)
            </label>
            <input
              type="text"
              value={holidayDatesText}
              onChange={(e) => setHolidayDatesText(e.target.value)}
              placeholder="e.g. 2026-12-25"
              className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
            <Calendar className="h-4 w-4 text-sky-500" />
            <span>
              Weekdays:{" "}
              <strong>{estimationStats.totalWeekdays}</strong>
            </span>
            <span>
              Weekday Holidays:{" "}
              <strong className="text-purple-500">
                −{estimationStats.weekdayHolidays.length}
              </strong>
              {estimationStats.weekendHolidays.length > 0 && (
                <span className="ml-1 text-[10px] text-[var(--text-muted)]">
                  ({estimationStats.weekendHolidays.length} on weekend ignored)
                </span>
              )}
            </span>
            <span>
              Leaves:{" "}
              <strong className="text-rose-500">
                −{estimationStats.leaves}
              </strong>
            </span>
            <span className="ml-auto font-semibold text-emerald-500">
              Effective Working Days: {estimationStats.effectiveWorkingDays}
            </span>
          </div>
        </div>

        {/* Preview Table */}
        <div className="mt-4 overflow-auto rounded-xl border border-[var(--border-main)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
              <tr>
                <th className="w-8 px-3 py-2"></th>
                <th className="px-3 py-2">Ticket Summary</th>
                <th className="px-3 py-2">Issue Type</th>
                <th className="px-3 py-2">Estimate (Editable)</th>
                <th className="px-3 py-2">Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {previewTickets.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--bg-hover)]">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(e) =>
                        setPreviewTickets((prev) =>
                          prev.map((p) =>
                            p.id === row.id
                              ? { ...p, enabled: e.target.checked }
                              : p
                          )
                        )
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={row.summary}
                      onChange={(e) =>
                        setPreviewTickets((prev) =>
                          prev.map((p) =>
                            p.id === row.id
                              ? { ...p, summary: e.target.value }
                              : p
                          )
                        )
                      }
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 font-medium text-[var(--text-primary)] hover:border-[var(--border-main)] focus:border-sky-500 focus:bg-[var(--bg-subtle)] focus:outline-none"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={row.issueType}
                      onChange={(e) =>
                        setPreviewTickets((prev) =>
                          prev.map((p) =>
                            p.id === row.id
                              ? { ...p, issueType: e.target.value }
                              : p
                          )
                        )
                      }
                      className="rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="Task">Task</option>
                      <option value="Adhoc">Adhoc</option>
                      <option value="Story">Story</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={row.estimate}
                      onChange={(e) =>
                        setPreviewTickets((prev) =>
                          prev.map((p) =>
                            p.id === row.id
                              ? { ...p, estimate: e.target.value }
                              : p
                          )
                        )
                      }
                      className="w-24 rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-semibold text-sky-500"
                    />
                  </td>
                  <td className="px-3 py-2 text-[11px] text-[var(--text-muted)]">
                    {row.formula}
                    {row.templateKey && (
                      <span className="ml-1.5 text-[10px] text-sky-500">
                        · tpl {row.templateKey}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex justify-end">
          <button
            type="button"
            disabled={
              creating || previewTickets.filter((t) => t.enabled).length === 0
            }
            onClick={handleCreateNewTickets}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {creating
              ? "Creating in Jira..."
              : `Create ${
                  previewTickets.filter((t) => t.enabled).length
                } Tickets in Jira`}
          </button>
        </div>
      </section>
    </div>
  );
}
