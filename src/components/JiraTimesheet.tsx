"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import type { CalendarStatus } from "@/lib/calendar";
import type { JiraCachedTicket } from "@/lib/jira";
import {
  ComputedWorklogRow,
  extractTicketKey,
  formatMinutes,
} from "@/lib/worklogs";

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

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const ATTENDANCE_BADGE: Record<CalendarStatus, string> = {
  WFO: "bg-sky-500/15 text-sky-500 border-sky-500/30",
  WFH: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  WO: "bg-slate-500/10 text-[var(--text-muted)] border-[var(--border-main)]",
  Holiday: "bg-purple-500/15 text-purple-500 border-purple-500/30",
  Leave: "bg-rose-500/15 text-rose-500 border-rose-500/30",
  HD: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  "CO+": "bg-teal-500/15 text-teal-500 border-teal-500/30",
  "CO-": "bg-orange-500/15 text-orange-500 border-orange-500/30",
};

function formatShortDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${SHORT_MONTHS[m - 1] ?? m} ${y}`;
}

function getDayNameFromIso(iso: string): { name: string; dow: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { name: DAY_NAMES[dow], dow };
}

interface Props {
  today: string;
  calendarStatusByDate: Map<string, CalendarStatus>;
  dayMetaByDate: Map<string, { sprint?: number }>;
  requiredHoursByStatus: Record<string, number>;
  tickets: JiraCachedTicket[];
  onSelectTicket: (ticketKey: string) => void;
}

export default function JiraTimesheet({
  today,
  calendarStatusByDate,
  dayMetaByDate,
  requiredHoursByStatus,
  tickets,
  onSelectTicket,
}: Props) {
  const [entries, setEntries] = useState<ComputedWorklogRow[]>([]);
  const [tsAnchorDate, setTsAnchorDate] = useState(today);
  const [tsRangeMode, setTsRangeMode] = useState<"week" | "sprint">("week");
  const [tsCellTarget, setTsCellTarget] = useState<{
    label: string;
    link: string;
    type: string;
    partner: string;
    date: string;
  } | null>(null);
  const [tsCellDuration, setTsCellDuration] = useState("1h");
  const [tsCellRemark, setTsCellRemark] = useState("");
  const [tsAlsoPushJira, setTsAlsoPushJira] = useState(true);
  const [jiraWorklogs, setJiraWorklogs] = useState<
    Array<{ ticket_key: string; date: string; minutes: number }>
  >([]);
  const [jiraWlConfigured, setJiraWlConfigured] = useState(false);
  const [jiraWlBaseUrl, setJiraWlBaseUrl] = useState(
    "https://liquiloans.atlassian.net"
  );
  const [syncingJiraWl, setSyncingJiraWl] = useState(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const getRequiredMinutes = useCallback(
    (status: CalendarStatus | undefined, dateIso: string) => {
      if (status) {
        return Math.round((requiredHoursByStatus[status] ?? 0) * 60);
      }
      const { dow } = getDayNameFromIso(dateIso);
      const fallback: CalendarStatus = dow === 0 || dow === 6 ? "WO" : "WFO";
      return Math.round((requiredHoursByStatus[fallback] ?? 0) * 60);
    },
    [requiredHoursByStatus]
  );

  const loadLocalWorklogs = useCallback(async () => {
    const res = await fetch("/api/worklog", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setEntries(json.entries ?? []);
    }
  }, []);

  useEffect(() => {
    loadLocalWorklogs();
  }, [loadLocalWorklogs]);

  const timesheetData = useMemo(() => {
    const [ay, am, ad] = tsAnchorDate.split("-").map(Number);
    const anchorUtc = new Date(Date.UTC(ay, am - 1, ad));
    let dates: string[] = [];

    if (tsRangeMode === "week") {
      const dow = anchorUtc.getUTCDay();
      const offsetToMon = dow === 0 ? -6 : 1 - dow;
      const monMs = anchorUtc.getTime() + offsetToMon * 86400000;
      for (let i = 0; i < 7; i++) {
        const dt = new Date(monMs + i * 86400000);
        dates.push(
          `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
            2,
            "0"
          )}-${String(dt.getUTCDate()).padStart(2, "0")}`
        );
      }
    } else {
      const targetSprint = dayMetaByDate.get(tsAnchorDate)?.sprint;
      if (targetSprint !== undefined) {
        const sprintDates: string[] = [];
        for (const [dIso, meta] of dayMetaByDate.entries()) {
          if (meta.sprint === targetSprint) sprintDates.push(dIso);
        }
        dates = sprintDates.sort();
      }
      if (dates.length === 0) {
        for (let i = -6; i <= 7; i++) {
          const dt = new Date(anchorUtc.getTime() + i * 86400000);
          dates.push(
            `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
              2,
              "0"
            )}-${String(dt.getUTCDate()).padStart(2, "0")}`
          );
        }
      }
    }

    const dateSet = new Set(dates);
    const jiraSummaryMap = new Map(
      tickets.map((jt) => [jt.ticket_key, jt.summary])
    );

    const rowMap = new Map<
      string,
      {
        rowKey: string;
        label: string;
        subtitle: string;
        link: string;
        type: string;
        partner: string;
        byDate: Record<string, number>;
        jiraByDate: Record<string, number>;
        totalMinutes: number;
        jiraTotalMinutes: number;
      }
    >();
    const colTotals: Record<string, number> = {};
    const jiraColTotals: Record<string, number> = {};
    for (const d of dates) {
      colTotals[d] = 0;
      jiraColTotals[d] = 0;
    }
    let grandTotal = 0;
    let jiraGrandTotal = 0;

    for (const r of entries) {
      if (!dateSet.has(r.date)) continue;
      const tKey = r.link ? extractTicketKey(r.link) : "";
      const rowKey = r.link ? `link:${tKey}` : `type:${r.type}::${r.partner}`;
      const label = tKey || r.type || "Adhoc";
      const subtitle = tKey
        ? jiraSummaryMap.get(tKey) || r.remarks || r.partner
        : r.partner || r.remarks;

      let row = rowMap.get(rowKey);
      if (!row) {
        row = {
          rowKey,
          label,
          subtitle,
          link: r.link,
          type: r.type,
          partner: r.partner,
          byDate: {},
          jiraByDate: {},
          totalMinutes: 0,
          jiraTotalMinutes: 0,
        };
        rowMap.set(rowKey, row);
      }
      row.byDate[r.date] = (row.byDate[r.date] ?? 0) + r.minutes;
      row.totalMinutes += r.minutes;
      colTotals[r.date] = (colTotals[r.date] ?? 0) + r.minutes;
      grandTotal += r.minutes;
    }

    for (const jw of jiraWorklogs) {
      if (!dateSet.has(jw.date)) continue;
      const rowKey = `link:${jw.ticket_key}`;
      let row = rowMap.get(rowKey);
      if (!row) {
        row = {
          rowKey,
          label: jw.ticket_key,
          subtitle: jiraSummaryMap.get(jw.ticket_key) || "",
          link: `${jiraWlBaseUrl}/browse/${jw.ticket_key}`,
          type: "Ticket",
          partner: "Ticket Development",
          byDate: {},
          jiraByDate: {},
          totalMinutes: 0,
          jiraTotalMinutes: 0,
        };
        rowMap.set(rowKey, row);
      }
      row.jiraByDate[jw.date] = (row.jiraByDate[jw.date] ?? 0) + jw.minutes;
      row.jiraTotalMinutes += jw.minutes;
      jiraColTotals[jw.date] = (jiraColTotals[jw.date] ?? 0) + jw.minutes;
      jiraGrandTotal += jw.minutes;
    }

    const rows = Array.from(rowMap.values()).sort(
      (a, b) =>
        b.totalMinutes +
        b.jiraTotalMinutes -
        (a.totalMinutes + a.jiraTotalMinutes)
    );

    return {
      dates,
      rows,
      colTotals,
      jiraColTotals,
      grandTotal,
      jiraGrandTotal,
    };
  }, [
    tsAnchorDate,
    tsRangeMode,
    entries,
    dayMetaByDate,
    tickets,
    jiraWorklogs,
    jiraWlBaseUrl,
  ]);

  const loadJiraWorklogs = useCallback(
    async (startDate: string, endDate: string, sync = false) => {
      if (sync) setSyncingJiraWl(true);
      try {
        const params = new URLSearchParams({
          startDate,
          endDate,
          ...(sync ? { sync: "true" } : {}),
        });
        const res = await fetch(`/api/jira/worklogs?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          if (sync) {
            setBanner({
              type: "err",
              text: json.error || "Failed to sync Jira worklogs",
            });
          }
          return;
        }
        setJiraWlConfigured(Boolean(json.configured));
        if (json.baseUrl) setJiraWlBaseUrl(json.baseUrl);
        setJiraWorklogs(json.worklogs ?? []);
        if (sync) {
          setBanner({
            type: "ok",
            text: `Synced ${json.syncedCount ?? 0} Jira worklogs for ${formatShortDate(
              startDate
            )} → ${formatShortDate(endDate)}.`,
          });
        }
      } finally {
        setSyncingJiraWl(false);
      }
    },
    []
  );

  const tsStartDate = timesheetData.dates[0] ?? "";
  const tsEndDate = timesheetData.dates[timesheetData.dates.length - 1] ?? "";

  useEffect(() => {
    if (tsStartDate && tsEndDate) {
      loadJiraWorklogs(tsStartDate, tsEndDate, false);
    }
  }, [tsStartDate, tsEndDate, loadJiraWorklogs]);

  const shiftTsAnchor = (daysDelta: number) => {
    const [y, m, d] = tsAnchorDate.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + daysDelta));
    setTsAnchorDate(
      `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
        2,
        "0"
      )}-${String(dt.getUTCDate()).padStart(2, "0")}`
    );
  };

  const handleLogTimesheetCell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tsCellTarget) return;
    const isJiraTicket = /^[A-Z]+-\d+$/i.test(tsCellTarget.label);
    if (tsAlsoPushJira && isJiraTicket && jiraWlConfigured) {
      await fetch("/api/jira/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "worklog",
          ticketKey: tsCellTarget.label,
          date: tsCellTarget.date,
          duration: tsCellDuration,
          comment: tsCellRemark.trim() || tsCellTarget.label,
          alsoLocal: true,
        }),
      });
      if (timesheetData.dates.length > 0) {
        await loadJiraWorklogs(
          timesheetData.dates[0],
          timesheetData.dates[timesheetData.dates.length - 1],
          true
        );
      }
    } else {
      await fetch("/api/worklog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: tsCellTarget.date,
          type: tsCellTarget.type,
          partner: tsCellTarget.partner,
          remarks: tsCellRemark.trim() || tsCellTarget.label,
          duration: tsCellDuration,
          link: tsCellTarget.link,
        }),
      });
    }
    setTsCellTarget(null);
    setTsCellRemark("");
    await loadLocalWorklogs();
  };

  return (
    <div className="space-y-3">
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

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTsRangeMode("week")}
              className={`rounded-md px-2.5 py-1 font-medium ${
                tsRangeMode === "week"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)]"
              }`}
            >
              Week (7d)
            </button>
            <button
              type="button"
              onClick={() => setTsRangeMode("sprint")}
              className={`rounded-md px-2.5 py-1 font-medium ${
                tsRangeMode === "sprint"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)]"
              }`}
            >
              Sprint (14d)
            </button>
          </div>
          <button
            type="button"
            onClick={() => shiftTsAnchor(tsRangeMode === "week" ? -7 : -14)}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {timesheetData.dates.length > 0
              ? `${formatShortDate(
                  timesheetData.dates[0]
                )} → ${formatShortDate(
                  timesheetData.dates[timesheetData.dates.length - 1]
                )}`
              : ""}
          </span>
          <button
            type="button"
            onClick={() => shiftTsAnchor(tsRangeMode === "week" ? 7 : 14)}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTsAnchorDate(today)}
            className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-500"
          >
            Current
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
          <span>
            Local:{" "}
            <strong className="text-sky-500">
              {formatMinutes(timesheetData.grandTotal)}
            </strong>
          </span>
          <span>
            Jira:{" "}
            <strong
              className={
                timesheetData.jiraGrandTotal === timesheetData.grandTotal
                  ? "text-emerald-500"
                  : "text-amber-500"
              }
            >
              {formatMinutes(timesheetData.jiraGrandTotal)}
            </strong>
          </span>
          <button
            type="button"
            disabled={
              !jiraWlConfigured ||
              syncingJiraWl ||
              timesheetData.dates.length === 0
            }
            onClick={() =>
              loadJiraWorklogs(
                timesheetData.dates[0],
                timesheetData.dates[timesheetData.dates.length - 1],
                true
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncingJiraWl ? "animate-spin" : ""}`}
            />
            {syncingJiraWl ? "Syncing Jira..." : "Sync Jira Worklogs"}
          </button>
        </div>
      </div>

      {tsCellTarget && (
        <form
          onSubmit={handleLogTimesheetCell}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-xs"
        >
          <span className="font-semibold text-[var(--text-primary)]">
            Log on {tsCellTarget.label} ({formatShortDate(tsCellTarget.date)}):
          </span>
          <input
            type="text"
            value={tsCellDuration}
            onChange={(e) => setTsCellDuration(e.target.value)}
            placeholder="30m, 1h"
            className="w-20 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
          />
          <input
            type="text"
            value={tsCellRemark}
            onChange={(e) => setTsCellRemark(e.target.value)}
            placeholder="Remark (optional)..."
            className="min-w-[200px] flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
          />
          {/^[A-Z]+-\d+$/i.test(tsCellTarget.label) && jiraWlConfigured && (
            <label className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={tsAlsoPushJira}
                onChange={(e) => setTsAlsoPushJira(e.target.checked)}
              />
              Also log to Jira
            </label>
          )}
          <button
            type="submit"
            className="rounded-lg bg-sky-500 px-3 py-1 font-semibold text-white hover:bg-sky-400"
          >
            Add Time
          </button>
          <button
            type="button"
            onClick={() => setTsCellTarget(null)}
            className="rounded-lg border border-[var(--border-main)] px-2.5 py-1 text-[var(--text-secondary)]"
          >
            Cancel
          </button>
        </form>
      )}

      <div className="overflow-auto rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)]">
            <tr>
              <th className="sticky left-0 z-10 min-w-[210px] bg-[var(--bg-card)] px-3 py-2.5">
                Ticket / Category
              </th>
              {timesheetData.dates.map((dIso) => {
                const { name, dow } = getDayNameFromIso(dIso);
                const att =
                  calendarStatusByDate.get(dIso) ??
                  (dow === 0 || dow === 6 ? "WO" : "WFO");
                const isToday = dIso === today;
                return (
                  <th
                    key={dIso}
                    className={`min-w-[82px] px-2 py-2 text-center ${
                      isToday ? "bg-sky-500/10" : ""
                    }`}
                  >
                    <div
                      className={`font-semibold tabular-nums ${
                        isToday ? "text-sky-500" : "text-[var(--text-primary)]"
                      }`}
                    >
                      {dIso.slice(8, 10)}{" "}
                      {SHORT_MONTHS[Number(dIso.slice(5, 7)) - 1]}
                    </div>
                    <div className="mt-0.5 flex items-center justify-center gap-1 text-[10px]">
                      <span>{name.slice(0, 3)}</span>
                      <span
                        className={`rounded border px-1 text-[9px] ${ATTENDANCE_BADGE[att]}`}
                      >
                        {att}
                      </span>
                    </div>
                  </th>
                );
              })}
              <th className="px-3 py-2.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-main)]">
            {timesheetData.rows.map((row) => (
              <tr key={row.rowKey} className="hover:bg-[var(--bg-hover)]">
                <td className="sticky left-0 z-10 max-w-[240px] bg-[var(--bg-card)] px-3 py-2">
                  <div className="flex items-center gap-1.5 font-semibold text-sky-500">
                    {row.link ? (
                      <button
                        type="button"
                        onClick={() => onSelectTicket(row.label)}
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        {row.label}
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    ) : (
                      <span className="text-[var(--text-primary)]">
                        {row.label}
                      </span>
                    )}
                  </div>
                  {row.subtitle && (
                    <div className="truncate text-[10px] text-[var(--text-muted)]">
                      {row.subtitle}
                    </div>
                  )}
                </td>
                {timesheetData.dates.map((dIso) => {
                  const mins = row.byDate[dIso] ?? 0;
                  const jMins = row.jiraByDate[dIso] ?? 0;
                  const isToday = dIso === today;
                  const isTicketRow = Boolean(row.link);
                  const isMatched = isTicketRow && mins > 0 && mins === jMins;
                  const isMismatch =
                    isTicketRow && (mins > 0 || jMins > 0) && mins !== jMins;
                  return (
                    <td
                      key={dIso}
                      className={`px-2 py-2 text-center ${
                        isToday ? "bg-sky-500/5" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setTsCellTarget({
                            label: row.label,
                            link: row.link,
                            type: row.type,
                            partner: row.partner,
                            date: dIso,
                          })
                        }
                        className={`w-full rounded-md px-1.5 py-1 text-[11px] font-semibold tabular-nums transition ${
                          mins > 0
                            ? "bg-sky-500/15 text-sky-500 hover:bg-sky-500/25"
                            : jMins > 0
                              ? "bg-purple-500/10 text-purple-500 hover:bg-purple-500/20"
                              : "text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <div>{mins > 0 ? formatMinutes(mins) : "—"}</div>
                        {(jMins > 0 || (isMismatch && jiraWlConfigured)) && (
                          <div
                            className={`text-[9px] font-medium ${
                              isMatched ? "text-emerald-500" : "text-amber-500"
                            }`}
                          >
                            {isMatched ? "✓ " : ""}J:{" "}
                            {jMins > 0 ? formatMinutes(jMins) : "0m"}
                          </div>
                        )}
                      </button>
                    </td>
                  );
                })}
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">
                  <div className="text-emerald-500">
                    {formatMinutes(row.totalMinutes)}
                  </div>
                  {row.link && (jiraWlConfigured || row.jiraTotalMinutes > 0) && (
                    <div
                      className={`text-[10px] ${
                        row.totalMinutes === row.jiraTotalMinutes
                          ? "text-emerald-500"
                          : "text-amber-500"
                      }`}
                    >
                      J: {formatMinutes(row.jiraTotalMinutes)}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {timesheetData.rows.length === 0 && (
              <tr>
                <td
                  colSpan={timesheetData.dates.length + 2}
                  className="px-4 py-8 text-center text-[var(--text-muted)]"
                >
                  No worklogs recorded in this period.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t-2 border-[var(--border-main)] bg-[var(--bg-subtle)] text-xs font-semibold">
            <tr>
              <td className="sticky left-0 z-10 bg-[var(--bg-subtle)] px-3 py-2.5 text-[var(--text-primary)]">
                Day Total / Target
              </td>
              {timesheetData.dates.map((dIso) => {
                const mins = timesheetData.colTotals[dIso] ?? 0;
                const jMins = timesheetData.jiraColTotals[dIso] ?? 0;
                const { dow } = getDayNameFromIso(dIso);
                const att =
                  calendarStatusByDate.get(dIso) ??
                  (dow === 0 || dow === 6 ? "WO" : "WFO");
                const targetMin = getRequiredMinutes(att, dIso);
                const met = targetMin > 0 && mins >= targetMin;
                const under =
                  targetMin > 0 && mins < targetMin && dIso <= today;
                return (
                  <td
                    key={dIso}
                    className={`px-2 py-2.5 text-center tabular-nums ${
                      met
                        ? "text-emerald-500"
                        : under
                          ? "text-rose-500"
                          : "text-[var(--text-secondary)]"
                    }`}
                  >
                    <div>{formatMinutes(mins)}</div>
                    {targetMin > 0 && (
                      <div className="text-[9px] font-normal text-[var(--text-muted)]">
                        / {formatMinutes(targetMin)}
                      </div>
                    )}
                    {(jMins > 0 || jiraWlConfigured) && (
                      <div
                        className={`text-[9px] font-medium ${
                          jMins === mins && mins > 0
                            ? "text-emerald-500"
                            : "text-amber-500"
                        }`}
                      >
                        J: {formatMinutes(jMins)}
                      </div>
                    )}
                  </td>
                );
              })}
              <td className="px-3 py-2.5 text-right tabular-nums">
                <div className="text-sky-500">
                  {formatMinutes(timesheetData.grandTotal)}
                </div>
                {(timesheetData.jiraGrandTotal > 0 || jiraWlConfigured) && (
                  <div
                    className={`text-[10px] ${
                      timesheetData.jiraGrandTotal === timesheetData.grandTotal
                        ? "text-emerald-500"
                        : "text-amber-500"
                    }`}
                  >
                    J: {formatMinutes(timesheetData.jiraGrandTotal)}
                  </div>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
