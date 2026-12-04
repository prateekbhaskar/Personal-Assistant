"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRightCircle,
  BarChart3,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CopyPlus,
  Download,
  ExternalLink,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Scale,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import type { CalendarStatus } from "@/lib/calendar";
import JiraTicketModal from "./JiraTicketModal";
import {
  ComputedWorklogRow,
  DAILY_STATUSES,
  DailyStatus,
  DailyWorklogRow,
  extractTicketKey,
  formatMinutes,
  WORKLOG_PARTNERS,
  WORKLOG_TYPES,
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

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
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

function formatShortDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${SHORT_MONTHS[m - 1] ?? m} ${y}`;
}

function formatMonthLabel(monthKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [y, m] = monthKey.split("-").map(Number);
  return `${MONTH_NAMES[m - 1] ?? m} ${y}`;
}

function getDayNameFromIso(iso: string): { name: string; dow: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { name: DAY_NAMES[dow], dow };
}

function AutoGrowTextarea({
  defaultValue,
  placeholder,
  className,
  onSave,
}: {
  defaultValue: string;
  placeholder?: string;
  className?: string;
  onSave: (val: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useEffect(() => {
    resize();
  }, [defaultValue, resize]);

  return (
    <textarea
      ref={ref}
      rows={1}
      defaultValue={defaultValue}
      placeholder={placeholder}
      onInput={resize}
      onBlur={(e) => onSave(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={`w-full resize-none overflow-hidden bg-transparent leading-snug outline-none ${
        className ?? ""
      }`}
    />
  );
}

function shiftMonthKeyLocal(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}`;
}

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

const DAILY_STATUS_STYLE: Record<DailyStatus, string> = {
  Done: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  Progress: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  Todo: "bg-sky-500/15 text-sky-500 border-sky-500/30",
  Postponed: "bg-slate-500/15 text-[var(--text-muted)] border-[var(--border-main)]",
};

interface DailyApiResponse {
  targetDate: string;
  dayTotalMinutes: number;
  entries: DailyWorklogRow[];
  allEntries: DailyWorklogRow[];
  carryoverCandidates: DailyWorklogRow[];
}

interface WorklogApiResponse {
  entries: ComputedWorklogRow[];
  daySummaries: Array<{ date: string; totalMinutes: number; entryCount: number }>;
  ticketSummaries: Array<{
    link: string;
    ticketKey: string;
    ticketSummary?: string;
    totalMinutes: number;
    count: number;
  }>;
}

interface Props {
  mode: "daily" | "cumulative";
  today: string;
  calendarStatusByDate: Map<string, CalendarStatus>;
  dayMetaByDate: Map<
    string,
    { status: CalendarStatus; sprint: number; paymentCycleKey: string }
  >;
  requiredHoursByStatus: Record<CalendarStatus, number>;
  onMarkCompOff: (date: string) => Promise<void>;
}

export default function WorklogWorkspace({
  mode,
  today,
  calendarStatusByDate,
  dayMetaByDate,
  requiredHoursByStatus,
  onMarkCompOff,
}: Props) {
  const [selectedDate, setSelectedDate] = useState(today);
  const [banner, setBanner] = useState<string | null>(null);

  // Daily Worklog state
  const [dailyData, setDailyData] = useState<DailyApiResponse | null>(null);
  const [dailyScope, setDailyScope] = useState<"date" | "all">("date");
  const [newTask, setNewTask] = useState("");
  const [newTicket, setNewTicket] = useState("");
  const [newDailyStatus, setNewDailyStatus] = useState<DailyStatus>("Todo");
  const [newDuration, setNewDuration] = useState("");
  const [newComment, setNewComment] = useState("");
  const [promoteDurationById, setPromoteDurationById] = useState<
    Record<number, string>
  >({});

  // Live Task Timer state
  const [activeTimer, setActiveTimer] = useState<{
    id: number;
    task: string;
    startedAt: number | null;
    accumulatedMs: number;
    baseMinutes: number;
  } | null>(null);
  const [timerTick, setTimerTick] = useState(0);

  // Cumulative Worklog state
  const [wlData, setWlData] = useState<WorklogApiResponse | null>(null);
  const [wlView, setWlView] = useState<
    "entries" | "tickets" | "days" | "summary" | "audit"
  >("entries");

  // Recurring Daily Tasks state
  const [recurringTasks, setRecurringTasks] = useState<
    Array<{
      id: number;
      task: string;
      ticket: string;
      comment: string;
      minutes: number;
      days_of_week: string;
    }>
  >([]);
  const [showRecurringPanel, setShowRecurringPanel] = useState(false);
  const [recTaskInput, setRecTaskInput] = useState("");
  const [recTicketInput, setRecTicketInput] = useState("");
  const [recDurationInput, setRecDurationInput] = useState("0.5");
  const [recDaysInput, setRecDaysInput] = useState<number[]>([1, 2, 3, 4, 5]);
  const [recBusy, setRecBusy] = useState(false);

  // Timesheet Audit state
  const [auditMonth, setAuditMonth] = useState(today.slice(0, 7));
  const [auditMode, setAuditMode] = useState<"cycle" | "calendar">("cycle");
  const [auditData, setAuditData] = useState<{
    startDate: string;
    endDate: string;
    rows: Array<{
      date: string;
      dayName: string;
      status: string;
      checkIn: string;
      checkOut: string;
      requiredMinutes: number;
      localMinutes: number;
      jiraMinutes: number;
      pendingMinutes: number;
      gapMinutes: number;
    }>;
  } | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [entriesSearch, setEntriesSearch] = useState("");
  const [entriesTypeFilter, setEntriesTypeFilter] = useState("ALL");
  const [entriesPeriodFilter, setEntriesPeriodFilter] = useState("ALL");
  const [jiraTickets, setJiraTickets] = useState<
    Array<{ ticket_key: string; summary: string; status: string; url: string }>
  >([]);
  const [searchingLiveJira, setSearchingLiveJira] = useState(false);
  const lastLiveQueryRef = useRef("");
  const [modalTicketKey, setModalTicketKey] = useState<string | null>(null);
  const [promoteJiraPrompt, setPromoteJiraPrompt] = useState<Array<{
    worklogId: number;
    ticketKey: string;
    date: string;
    minutes: number;
    remarks: string;
  }> | null>(null);
  const [selectedWlIds, setSelectedWlIds] = useState<Set<number>>(new Set());
  const [selectedDailyIds, setSelectedDailyIds] = useState<Set<number>>(
    new Set()
  );
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { kind: "daily"; rows: DailyWorklogRow[] }
    | { kind: "worklog"; rows: ComputedWorklogRow[] }
    | null
  >(null);
  const [entriesJiraFilter, setEntriesJiraFilter] = useState<
    "ALL" | "PENDING" | "SYNCED"
  >("ALL");
  const [pushingJira, setPushingJira] = useState(false);
  const [jiraPushConfirm, setJiraPushConfirm] = useState<{
    title: string;
    rows: ComputedWorklogRow[];
  } | null>(null);
  const [showDailyTicketMenu, setShowDailyTicketMenu] = useState(false);
  const [showWlTicketMenu, setShowWlTicketMenu] = useState(false);
  const [wlDate, setWlDate] = useState(today);
  const [wlDuration, setWlDuration] = useState("1h");
  const [wlType, setWlType] = useState("Ticket");
  const [wlPartner, setWlPartner] = useState("Ticket Development");
  const [wlRemarks, setWlRemarks] = useState("");
  const [wlLink, setWlLink] = useState("");
  const [showMiniCalendar, setShowMiniCalendar] = useState(false);
  const [miniCalMonth, setMiniCalMonth] = useState(today.slice(0, 7));
  const [creatingJiraId, setCreatingJiraId] = useState<number | null>(null);
  const dailyCsvInputRef = useRef<HTMLInputElement | null>(null);
  const wlCsvInputRef = useRef<HTMLInputElement | null>(null);
  const [byDayMissingOnly, setByDayMissingOnly] = useState(false);
  const [expandedTicketLink, setExpandedTicketLink] = useState<string | null>(
    null
  );
  const [expandedDayDate, setExpandedDayDate] = useState<string | null>(null);

  const fetchDaily = useCallback(async () => {
    const res = await fetch(
      `/api/daily-worklog?date=${encodeURIComponent(selectedDate)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      setDailyData(await res.json());
    }
  }, [selectedDate]);

  const fetchWorklog = useCallback(async () => {
    const res = await fetch("/api/worklog", { cache: "no-store" });
    if (res.ok) {
      setWlData(await res.json());
    }
  }, []);

  const fetchRecurring = useCallback(async () => {
    const res = await fetch("/api/recurring-tasks", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setRecurringTasks(Array.isArray(json.tasks) ? json.tasks : []);
    }
  }, []);

  const fetchAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await fetch(
        `/api/audit/timesheet?month=${encodeURIComponent(
          auditMonth
        )}&mode=${auditMode}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setAuditData(await res.json());
      }
    } finally {
      setAuditLoading(false);
    }
  }, [auditMonth, auditMode]);

  useEffect(() => {
    fetchDaily();
    fetchWorklog();
    fetchRecurring();
    fetch("/api/jira/tickets", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.tickets) setJiraTickets(j.tickets);
      })
      .catch(() => {});
  }, [fetchDaily, fetchWorklog, fetchRecurring]);

  useEffect(() => {
    if (mode === "cumulative" && wlView === "audit") {
      fetchAudit();
    }
  }, [mode, wlView, fetchAudit]);

  const handleApplyRecurringToday = async () => {
    setRecBusy(true);
    try {
      const res = await fetch("/api/recurring-tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "apply_today", date: selectedDate }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setBanner(
          json.added > 0
            ? `Added ${json.added} recurring task(s) for ${formatShortDate(
                selectedDate
              )}.`
            : `All due recurring tasks are already added for ${formatShortDate(
                selectedDate
              )}.`
        );
        await fetchDaily();
      }
    } finally {
      setRecBusy(false);
    }
  };

  const handleCreateRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recTaskInput.trim()) return;
    setRecBusy(true);
    try {
      const res = await fetch("/api/recurring-tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: recTaskInput.trim(),
          ticket: recTicketInput.trim(),
          duration: recDurationInput.trim(),
          daysOfWeek: recDaysInput,
        }),
      });
      if (res.ok) {
        setRecTaskInput("");
        setRecTicketInput("");
        await fetchRecurring();
      }
    } finally {
      setRecBusy(false);
    }
  };

  const handleDeleteRecurring = async (id: number) => {
    const res = await fetch(`/api/recurring-tasks?id=${id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await fetchRecurring();
    }
  };

  useEffect(() => {
    const activeQuery = (
      showDailyTicketMenu ? newTicket : showWlTicketMenu ? wlLink : ""
    ).trim();
    if (activeQuery.length < 3) return;
    const hasLocalMatch = jiraTickets.some(
      (t) =>
        t.ticket_key.toLowerCase().includes(activeQuery.toLowerCase()) ||
        t.summary.toLowerCase().includes(activeQuery.toLowerCase())
    );
    if (hasLocalMatch || lastLiveQueryRef.current === activeQuery) return;

    const timer = setTimeout(() => {
      lastLiveQueryRef.current = activeQuery;
      setSearchingLiveJira(true);
      fetch(`/api/jira/tickets?q=${encodeURIComponent(activeQuery)}`, {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (j?.tickets) setJiraTickets(j.tickets);
        })
        .catch(() => {})
        .finally(() => setSearchingLiveJira(false));
    }, 350);

    return () => clearTimeout(timer);
  }, [newTicket, wlLink, showDailyTicketMenu, showWlTicketMenu, jiraTickets]);

  // Restore timer from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem("pa_active_task_timer");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.id === "number") {
          setActiveTimer({
            id: parsed.id,
            task: parsed.task ?? "",
            startedAt: typeof parsed.startedAt === "number" ? parsed.startedAt : null,
            accumulatedMs: typeof parsed.accumulatedMs === "number" ? parsed.accumulatedMs : 0,
            baseMinutes: typeof parsed.baseMinutes === "number" ? parsed.baseMinutes : 0,
          });
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Tick every second while timer is running
  useEffect(() => {
    if (!activeTimer || activeTimer.startedAt === null) return;
    const interval = setInterval(() => setTimerTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [activeTimer]);

  const getTimerElapsedMs = (timer: NonNullable<typeof activeTimer>) => {
    void timerTick;
    return (
      timer.accumulatedMs +
      (timer.startedAt !== null ? Math.max(0, Date.now() - timer.startedAt) : 0)
    );
  };

  const formatTimerElapsed = (timer: NonNullable<typeof activeTimer>) => {
    const secs = Math.max(0, Math.floor(getTimerElapsedMs(timer) / 1000));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const persistTimer = (next: typeof activeTimer) => {
    setActiveTimer(next);
    try {
      if (next) {
        localStorage.setItem("pa_active_task_timer", JSON.stringify(next));
      } else {
        localStorage.removeItem("pa_active_task_timer");
      }
    } catch {
      // ignore
    }
  };

  const startTaskTimer = (row: DailyWorklogRow) => {
    persistTimer({
      id: row.id,
      task: row.task,
      startedAt: Date.now(),
      accumulatedMs: 0,
      baseMinutes: row.minutes || 0,
    });
  };

  const pauseTaskTimer = () => {
    if (!activeTimer || activeTimer.startedAt === null) return;
    persistTimer({
      ...activeTimer,
      accumulatedMs: getTimerElapsedMs(activeTimer),
      startedAt: null,
    });
  };

  const resumeTaskTimer = () => {
    if (!activeTimer || activeTimer.startedAt !== null) return;
    persistTimer({
      ...activeTimer,
      startedAt: Date.now(),
    });
  };

  const stopTaskTimer = async () => {
    if (!activeTimer) return;
    const totalMs = getTimerElapsedMs(activeTimer);
    const elapsedMins = Math.max(1, Math.round(totalMs / 60000));
    const id = activeTimer.id;
    const currentRow = (dailyData?.allEntries ?? []).find((r) => r.id === id);
    const currentMinutes = currentRow ? currentRow.minutes : activeTimer.baseMinutes;
    const newTotal = currentMinutes + elapsedMins;
    persistTimer(null);
    await fetch("/api/daily-worklog", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, minutes: newTotal }),
    });
    setBanner(`Added ${formatMinutes(elapsedMins)} from timer (Total: ${formatMinutes(newTotal)}).`);
    await Promise.all([fetchDaily(), fetchWorklog()]);
  };

  const handleAddDaily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTask.trim()) return;
    await fetch("/api/daily-worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: selectedDate,
        task: newTask,
        ticket: newTicket,
        status: newDailyStatus,
        duration: newDuration,
        comment: newComment,
      }),
    });
    setNewTask("");
    setNewTicket("");
    setNewDuration("");
    setNewComment("");
    await fetchDaily();
  };

  const handleUpdateDaily = async (
    id: number,
    patch: Partial<{
      task: string;
      status: DailyStatus;
      ticket: string;
      comment: string;
      duration: string;
    }>
  ) => {
    await fetch("/api/daily-worklog", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    await Promise.all([fetchDaily(), fetchWorklog()]);
  };

  const executeDeleteDaily = async (
    rows: DailyWorklogRow[],
    deleteLinkedWorklog: boolean,
    deleteFromJira: boolean
  ) => {
    if (rows.length === 0) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/daily-worklog", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: rows.map((r) => r.id),
          deleteLinkedWorklog,
          deleteFromJira,
        }),
      });
      const json = await res.json();
      const errSuffix =
        Array.isArray(json.jiraErrors) && json.jiraErrors.length > 0
          ? ` Jira errors: ${json.jiraErrors.join("; ")}`
          : "";
      setBanner(
        `Deleted ${json.deletedCount ?? rows.length} daily task(s)${
          json.jiraDeletedCount
            ? ` and ${json.jiraDeletedCount} Jira worklog(s)`
            : ""
        }.${errSuffix}`
      );
      setSelectedDailyIds(new Set());
      setDeleteConfirm(null);
      await Promise.all([fetchDaily(), fetchWorklog()]);
    } finally {
      setDeleting(false);
    }
  };

  const requestDeleteDaily = (rows: DailyWorklogRow[]) => {
    if (rows.length === 0) return;
    const hasLinkedOrJira = rows.some(
      (r) => Boolean(r.promoted_worklog_id) || Boolean(r.promoted_jira_worklog_id)
    );
    if (hasLinkedOrJira || rows.length > 1) {
      setDeleteConfirm({ kind: "daily", rows });
      return;
    }
    void executeDeleteDaily(rows, false, false);
  };

  const handleCarryover = async (ids: number[]) => {
    if (ids.length === 0) return;
    await fetch("/api/daily-worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "carryover",
        ids,
        targetDate: selectedDate,
      }),
    });
    setBanner(`Carried over ${ids.length} task(s) to ${formatShortDate(selectedDate)}.`);
    await fetchDaily();
  };

  const isJiraPushable = useCallback((r: ComputedWorklogRow) => {
    const key = r.link ? extractTicketKey(r.link) : "";
    return Boolean(
      r.link && /^[A-Z]+-\d+$/i.test(key) && r.minutes > 0 && !r.jira_worklog_id
    );
  }, []);

  const pushWorklogIdsToJira = async (ids: number[]) => {
    if (ids.length === 0) return;
    setPushingJira(true);
    try {
      const res = await fetch("/api/worklog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "push_jira", ids }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner(json.error || "Failed to push to Jira");
        return;
      }
      const errMsg =
        Array.isArray(json.errors) && json.errors.length > 0
          ? ` Errors: ${json.errors.join("; ")}`
          : "";
      setBanner(
        `Pushed ${json.pushedCount ?? 0} worklog(s) to Jira${
          json.linkedExistingCount
            ? ` (${json.linkedExistingCount} already on Jira — linked)`
            : ""
        }${
          json.skippedCount ? ` (${json.skippedCount} skipped)` : ""
        }.${errMsg}`
      );
      setSelectedWlIds(new Set());
      setJiraPushConfirm(null);
      setPromoteJiraPrompt(null);
      await fetchWorklog();
    } finally {
      setPushingJira(false);
    }
  };

  const handlePromote = async (row: DailyWorklogRow) => {
    const duration =
      promoteDurationById[row.id] ??
      (row.minutes > 0 ? formatMinutes(row.minutes) : "1h");
    const res = await fetch("/api/daily-worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "promote",
        id: row.id,
        duration,
      }),
    });
    const json = await res.json();
    if (
      res.ok &&
      json.worklogId &&
      json.ticketKey &&
      /^[A-Z]+-\d+$/i.test(json.ticketKey)
    ) {
      setPromoteJiraPrompt([
        {
          worklogId: json.worklogId,
          ticketKey: json.ticketKey,
          date: json.date,
          minutes: json.minutes,
          remarks: json.remarks,
        },
      ]);
      setBanner(null);
    } else {
      setBanner(`Promoted task to Cumulative Worklog (${duration}).`);
    }
    await Promise.all([fetchDaily(), fetchWorklog()]);
  };

  const handlePromoteBulk = async (rows: DailyWorklogRow[]) => {
    const unpromoted = rows.filter((r) => !r.promoted_worklog_id);
    if (unpromoted.length === 0) return;
    const res = await fetch("/api/daily-worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "promote_bulk",
        items: unpromoted.map((r) => ({
          id: r.id,
          duration:
            promoteDurationById[r.id] ??
            (r.minutes > 0 ? formatMinutes(r.minutes) : "1h"),
        })),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner(json.error || "Failed to push tasks to Worklog");
      return;
    }
    setSelectedDailyIds(new Set());
    if (Array.isArray(json.promotedItems) && json.promotedItems.length > 0) {
      setPromoteJiraPrompt(json.promotedItems);
      setBanner(
        `Pushed ${json.promotedCount ?? 0} task(s) to Worklog${
          json.skippedCount ? ` (${json.skippedCount} already pushed)` : ""
        }.`
      );
    } else {
      setBanner(
        `Pushed ${json.promotedCount ?? 0} task(s) to Cumulative Worklog.`
      );
    }
    await Promise.all([fetchDaily(), fetchWorklog()]);
  };

  const handleAddWorklog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wlRemarks.trim() && !wlLink.trim()) return;
    await fetch("/api/worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: wlDate,
        type: wlType,
        partner: wlPartner,
        remarks: wlRemarks,
        duration: wlDuration,
        link: wlLink,
      }),
    });
    setWlRemarks("");
    setWlLink("");
    await fetchWorklog();
  };

  const handleApplyDailyTemplate = async () => {
    await fetch("/api/worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "template", date: wlDate }),
    });
    setBanner(`Added DSM (30m) & Jira/Gantt Update (15m) for ${formatShortDate(wlDate)}.`);
    await fetchWorklog();
  };

  const handleUpdateWorklog = async (
    id: number,
    patch: Partial<{
      type: string;
      partner: string;
      remarks: string;
      duration: string;
      link: string;
    }>
  ) => {
    await fetch("/api/worklog", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    await Promise.all([fetchWorklog(), fetchDaily()]);
  };

  const executeDeleteWorklog = async (
    rows: ComputedWorklogRow[],
    deleteFromJira: boolean
  ) => {
    if (rows.length === 0) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/worklog", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: rows.map((r) => r.id),
          deleteFromJira,
        }),
      });
      const json = await res.json();
      const errSuffix =
        Array.isArray(json.jiraErrors) && json.jiraErrors.length > 0
          ? ` Jira errors: ${json.jiraErrors.join("; ")}`
          : "";
      setBanner(
        `Deleted ${json.deletedCount ?? rows.length} worklog entry(s)${
          json.jiraDeletedCount
            ? ` and ${json.jiraDeletedCount} Jira worklog(s)`
            : ""
        }.${errSuffix}`
      );
      setSelectedWlIds(new Set());
      setDeleteConfirm(null);
      await Promise.all([fetchWorklog(), fetchDaily()]);
    } finally {
      setDeleting(false);
    }
  };

  const requestDeleteWorklog = (rows: ComputedWorklogRow[]) => {
    if (rows.length === 0) return;
    const hasJira = rows.some((r) => Boolean(r.jira_worklog_id));
    if (hasJira || rows.length > 1) {
      setDeleteConfirm({ kind: "worklog", rows });
      return;
    }
    void executeDeleteWorklog(rows, false);
  };

  const exportWorklogCsv = () => {
    if (!wlData) return;
    const headers = [
      "Date",
      "Type",
      "Count",
      "Partner",
      "Remarks",
      "Duration",
      "Link",
      "Day Total",
      "Ticket Total",
      "Jira Worklog ID",
      "Jira Synced At",
    ];
    const lines = [
      headers.join(","),
      ...wlData.entries.map((r) =>
        [
          r.date,
          r.type,
          r.ticketCount,
          `"${(r.partner || "").replace(/"/g, '""')}"`,
          `"${(r.remarks || "").replace(/"/g, '""')}"`,
          formatMinutes(r.minutes),
          r.link,
          formatMinutes(r.dayTotalMinutes),
          formatMinutes(r.ticketTotalMinutes),
          r.jira_worklog_id || "",
          r.jira_synced_at || "",
        ].join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cumulative-worklog-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportDailyCsv = () => {
    if (!dailyData) return;
    const rowsToExport =
      dailyScope === "all" ? dailyData.allEntries : dailyData.entries;
    const headers = [
      "Date",
      "Task",
      "Status",
      "Ticket",
      "Comment",
      "Duration",
    ];
    const lines = [
      headers.join(","),
      ...rowsToExport.map((r) =>
        [
          r.date,
          `"${(r.task || "").replace(/"/g, '""')}"`,
          r.status,
          `"${(r.ticket || "").replace(/"/g, '""')}"`,
          `"${(r.comment || "").replace(/"/g, '""')}"`,
          r.minutes > 0 ? formatMinutes(r.minutes) : "0m",
        ].join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download =
      dailyScope === "all"
        ? `daily-worklog-all-${today}.csv`
        : `daily-worklog-${selectedDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateJiraFromDaily = async (id: number) => {
    setCreatingJiraId(id);
    try {
      const res = await fetch("/api/daily-worklog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "create_jira", id }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner(json.error || "Failed to create Jira ticket");
        return;
      }
      setBanner(`Created Jira ticket ${json.ticketKey} and linked it.`);
      await fetchDaily();
    } finally {
      setCreatingJiraId(null);
    }
  };

  const handleImportDailyCsv = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const csv = await file.text();
    const res = await fetch("/api/daily-worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "import_csv", csv }),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner(json.error || "Daily worklog CSV import failed");
      return;
    }
    setBanner(
      `Imported ${json.importedCount ?? 0} daily task(s)${
        json.skippedDuplicates
          ? ` (${json.skippedDuplicates} duplicate(s) skipped)`
          : ""
      }.`
    );
    await fetchDaily();
  };

  const handleImportWorklogCsv = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const csv = await file.text();
    const res = await fetch("/api/worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "import_csv", csv }),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner(json.error || "Worklog CSV import failed");
      return;
    }
    setBanner(
      `Imported ${json.importedCount ?? 0} worklog(s)${
        json.dailyCreatedCount
          ? ` (${json.dailyCreatedCount} added to Daily Worklog)`
          : ""
      }${
        json.skippedDuplicates
          ? ` (${json.skippedDuplicates} duplicate(s) skipped)`
          : ""
      }.`
    );
    await Promise.all([fetchWorklog(), fetchDaily()]);
  };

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

  const selectedDayCalendarStatus = calendarStatusByDate.get(selectedDate);
  const selectedDayTargetMinutes = getRequiredMinutes(
    selectedDayCalendarStatus,
    selectedDate
  );
  const dailyRows = useMemo(() => {
    if (!dailyData) return [];
    return dailyScope === "date" ? dailyData.entries : dailyData.allEntries;
  }, [dailyData, dailyScope]);

  const wlDateStatus = calendarStatusByDate.get(wlDate);
  const wlDateTargetMinutes = getRequiredMinutes(wlDateStatus, wlDate);
  const wlDateTotalMinutes = useMemo(() => {
    if (!wlData) return 0;
    return (
      wlData.daySummaries.find((d) => d.date === wlDate)?.totalMinutes ?? 0
    );
  }, [wlData, wlDate]);

  const daySummaryMap = useMemo(() => {
    const map = new Map<string, { totalMinutes: number; entryCount: number }>();
    for (const d of wlData?.daySummaries ?? []) {
      map.set(d.date, {
        totalMinutes: d.totalMinutes,
        entryCount: d.entryCount,
      });
    }
    return map;
  }, [wlData]);

  // Continuous dates from earliest worklog date through today (or latest log)
  const continuousByDayRows = useMemo(() => {
    const summaries = wlData?.daySummaries ?? [];
    const earliest =
      summaries.length > 0 ? summaries[summaries.length - 1].date : today;
    const latestLog = summaries.length > 0 ? summaries[0].date : today;
    const endIso = latestLog > today ? latestLog : today;
    const startIso = earliest < endIso ? earliest : endIso;

    const [sy, sm, sd] = startIso.split("-").map(Number);
    const [ey, em, ed] = endIso.split("-").map(Number);
    const startMs = Date.UTC(sy, sm - 1, sd);
    const endMs = Date.UTC(ey, em - 1, ed);
    const totalDays = Math.min(730, Math.max(0, Math.round((endMs - startMs) / 86400000)) + 1);

    const rows: Array<{
      date: string;
      dayName: string;
      attendance: CalendarStatus;
      totalMinutes: number;
      targetMinutes: number;
      entryCount: number;
      isUnderTarget: boolean;
    }> = [];

    for (let i = totalDays - 1; i >= 0; i--) {
      const dt = new Date(startMs + i * 86400000);
      const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
        2,
        "0"
      )}-${String(dt.getUTCDate()).padStart(2, "0")}`;
      const { name, dow } = getDayNameFromIso(iso);
      const isWeekend = dow === 0 || dow === 6;
      const attendance: CalendarStatus =
        calendarStatusByDate.get(iso) ?? (isWeekend ? "WO" : "WFO");
      const stats = daySummaryMap.get(iso);
      const totalMinutes = stats?.totalMinutes ?? 0;
      const entryCount = stats?.entryCount ?? 0;
      const targetMinutes = getRequiredMinutes(attendance, iso);
      const isUnderTarget =
        targetMinutes > 0 && totalMinutes < targetMinutes && iso <= today;

      rows.push({
        date: iso,
        dayName: name,
        attendance,
        totalMinutes,
        targetMinutes,
        entryCount,
        isUnderTarget,
      });
    }

    return byDayMissingOnly ? rows.filter((r) => r.isUnderTarget) : rows;
  }, [
    wlData,
    today,
    calendarStatusByDate,
    daySummaryMap,
    byDayMissingOnly,
    getRequiredMinutes,
  ]);

  // Mini-calendar month grid for Worklog
  const miniCalDays = useMemo(() => {
    if (!/^\d{4}-\d{2}$/.test(miniCalMonth)) {
      return { leading: 0, days: [] as Array<{ date: string; attendance: CalendarStatus; totalMinutes: number; isWeekend: boolean }> };
    }
    const [y, m] = miniCalMonth.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const leading = firstDow === 0 ? 6 : firstDow - 1;
    const days: Array<{
      date: string;
      attendance: CalendarStatus;
      totalMinutes: number;
      isWeekend: boolean;
    }> = [];

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(dayNum).padStart(
        2,
        "0"
      )}`;
      const { dow } = getDayNameFromIso(iso);
      const isWeekend = dow === 0 || dow === 6;
      const attendance: CalendarStatus =
        calendarStatusByDate.get(iso) ?? (isWeekend ? "WO" : "WFO");
      const totalMinutes = daySummaryMap.get(iso)?.totalMinutes ?? 0;
      days.push({ date: iso, attendance, totalMinutes, isWeekend });
    }
    return { leading, days };
  }, [miniCalMonth, calendarStatusByDate, daySummaryMap]);

  // Filtered Entries + Period Options + Sprint/Cycle Summary
  const periodOptions = useMemo(() => {
    const cycles = new Set<string>();
    const months = new Set<string>();
    for (const e of wlData?.entries ?? []) {
      months.add(e.date.slice(0, 7));
      const meta = dayMetaByDate.get(e.date);
      if (meta?.paymentCycleKey) cycles.add(meta.paymentCycleKey);
    }
    return {
      cycles: Array.from(cycles).sort().reverse(),
      months: Array.from(months).sort().reverse(),
    };
  }, [wlData, dayMetaByDate]);

  const filteredWorklogEntries = useMemo(() => {
    const q = entriesSearch.trim().toLowerCase();
    return (wlData?.entries ?? []).filter((r) => {
      if (entriesTypeFilter !== "ALL" && r.type !== entriesTypeFilter) {
        return false;
      }
      if (entriesPeriodFilter !== "ALL") {
        if (entriesPeriodFilter.startsWith("cycle:")) {
          const ck = entriesPeriodFilter.slice(6);
          const meta = dayMetaByDate.get(r.date);
          if (meta?.paymentCycleKey !== ck) return false;
        } else if (entriesPeriodFilter.startsWith("month:")) {
          const mk = entriesPeriodFilter.slice(6);
          if (!r.date.startsWith(mk)) return false;
        }
      }
      if (entriesJiraFilter === "PENDING" && !isJiraPushable(r)) {
        return false;
      }
      if (entriesJiraFilter === "SYNCED" && !r.jira_worklog_id) {
        return false;
      }
      if (q) {
        const hay = `${r.remarks} ${r.partner} ${r.link} ${extractTicketKey(r.link)} ${r.type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    wlData,
    entriesSearch,
    entriesTypeFilter,
    entriesPeriodFilter,
    entriesJiraFilter,
    isJiraPushable,
    dayMetaByDate,
  ]);

  const filteredEntriesTotalMinutes = useMemo(
    () => filteredWorklogEntries.reduce((sum, r) => sum + r.minutes, 0),
    [filteredWorklogEntries]
  );

  const worklogSummaryBreakdowns = useMemo(() => {
    const byCycle = new Map<
      string,
      { totalMinutes: number; count: number; byType: Record<string, number> }
    >();
    const bySprint = new Map<
      number,
      { totalMinutes: number; count: number; byType: Record<string, number> }
    >();
    const byType = new Map<string, { totalMinutes: number; count: number }>();
    let grandTotalMinutes = 0;

    for (const r of wlData?.entries ?? []) {
      grandTotalMinutes += r.minutes;
      const tStat = byType.get(r.type) ?? { totalMinutes: 0, count: 0 };
      tStat.totalMinutes += r.minutes;
      tStat.count += 1;
      byType.set(r.type, tStat);

      const meta = dayMetaByDate.get(r.date);
      if (meta?.paymentCycleKey) {
        const cStat = byCycle.get(meta.paymentCycleKey) ?? {
          totalMinutes: 0,
          count: 0,
          byType: {},
        };
        cStat.totalMinutes += r.minutes;
        cStat.count += 1;
        cStat.byType[r.type] = (cStat.byType[r.type] ?? 0) + r.minutes;
        byCycle.set(meta.paymentCycleKey, cStat);
      }
      if (meta?.sprint !== undefined) {
        const sStat = bySprint.get(meta.sprint) ?? {
          totalMinutes: 0,
          count: 0,
          byType: {},
        };
        sStat.totalMinutes += r.minutes;
        sStat.count += 1;
        sStat.byType[r.type] = (sStat.byType[r.type] ?? 0) + r.minutes;
        bySprint.set(meta.sprint, sStat);
      }
    }

    return {
      grandTotalMinutes,
      cycles: Array.from(byCycle.entries()).sort(([a], [b]) =>
        b.localeCompare(a)
      ),
      sprints: Array.from(bySprint.entries()).sort(([a], [b]) => b - a),
      types: Array.from(byType.entries()).sort(
        ([, a], [, b]) => b.totalMinutes - a.totalMinutes
      ),
    };
  }, [wlData, dayMetaByDate]);

  const matchJiraTickets = useCallback(
    (query: string) => {
      const q = query.trim().toLowerCase();
      if (!q) return jiraTickets.slice(0, 8);
      return jiraTickets
        .filter(
          (t) =>
            t.ticket_key.toLowerCase().includes(q) ||
            t.summary.toLowerCase().includes(q)
        )
        .slice(0, 8);
    },
    [jiraTickets]
  );

  if (mode === "daily") {
    return (
      <div className="space-y-4">
        {banner && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-500">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="font-semibold">
              ×
            </button>
          </div>
        )}

        {promoteJiraPrompt && promoteJiraPrompt.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-xs">
            <span className="text-[var(--text-primary)]">
              {promoteJiraPrompt.length === 1 ? (
                <>
                  Pushed{" "}
                  <strong className="text-sky-500">
                    {formatMinutes(promoteJiraPrompt[0].minutes)}
                  </strong>{" "}
                  on{" "}
                  <strong className="text-sky-500">
                    {promoteJiraPrompt[0].ticketKey}
                  </strong>{" "}
                  ({formatShortDate(promoteJiraPrompt[0].date)}) to Worklog. Send
                  this to Jira too?
                </>
              ) : (
                <>
                  {promoteJiraPrompt.length} Jira-tagged entry(s) totaling{" "}
                  <strong className="text-sky-500">
                    {formatMinutes(
                      promoteJiraPrompt.reduce((s, x) => s + x.minutes, 0)
                    )}
                  </strong>{" "}
                  (
                  {Array.from(
                    new Set(promoteJiraPrompt.map((x) => x.ticketKey))
                  ).join(", ")}
                  ) are ready. Send all to Jira too?
                </>
              )}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pushingJira}
                onClick={() =>
                  pushWorklogIdsToJira(
                    promoteJiraPrompt.map((x) => x.worklogId)
                  )
                }
                className="rounded-lg bg-sky-500 px-3 py-1 font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
              >
                {pushingJira
                  ? "Sending..."
                  : promoteJiraPrompt.length === 1
                    ? "Send to Jira"
                    : `Send All (${promoteJiraPrompt.length}) to Jira`}
              </button>
              <button
                type="button"
                onClick={() => setPromoteJiraPrompt(null)}
                className="rounded-lg border border-[var(--border-main)] px-2.5 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Skip
              </button>
            </div>
          </div>
        )}

        {/* Top Bar: Date + Calendar Status + Scope */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              title="Previous day"
              onClick={() => {
                const [y, m, d] = selectedDate.split("-").map(Number);
                const dt = new Date(Date.UTC(y, m - 1, d - 1));
                setSelectedDate(
                  `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`
                );
              }}
              className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
            />
            <button
              type="button"
              title="Next day"
              onClick={() => {
                const [y, m, d] = selectedDate.split("-").map(Number);
                const dt = new Date(Date.UTC(y, m - 1, d + 1));
                setSelectedDate(
                  `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`
                );
              }}
              className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <span className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)]">
              {getDayNameFromIso(selectedDate).name}
            </span>
            <button
              type="button"
              onClick={() => setSelectedDate(today)}
              className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-500 hover:bg-sky-500/25"
            >
              Today
            </button>
            {selectedDayCalendarStatus && (
              <span className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs text-[var(--text-secondary)]">
                Calendar: <strong>{selectedDayCalendarStatus}</strong>
              </span>
            )}
            {dayMetaByDate.get(selectedDate)?.sprint !== undefined && (
              <span className="rounded-lg border border-purple-500/30 bg-purple-500/15 px-2.5 py-1 text-xs font-medium text-purple-500">
                Sprint <strong>{dayMetaByDate.get(selectedDate)?.sprint}</strong>
              </span>
            )}
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs">
              <Clock className="h-3.5 w-3.5 text-sky-500" />
              <span className="text-[var(--text-muted)]">Day Total:</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatMinutes(dailyData?.dayTotalMinutes ?? 0)} /{" "}
                {formatMinutes(selectedDayTargetMinutes)}
              </span>
            </div>
            {activeTimer && (
              <div
                className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${
                  activeTimer.startedAt !== null
                    ? "border-emerald-500/40 bg-emerald-500/15"
                    : "border-amber-500/40 bg-amber-500/15"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    activeTimer.startedAt !== null
                      ? "animate-pulse bg-emerald-500"
                      : "bg-amber-500"
                  }`}
                />
                <span
                  className={`max-w-[140px] truncate font-medium ${
                    activeTimer.startedAt !== null
                      ? "text-emerald-500"
                      : "text-amber-500"
                  }`}
                >
                  {activeTimer.task}
                </span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    activeTimer.startedAt !== null
                      ? "text-emerald-500"
                      : "text-amber-500"
                  }`}
                >
                  {formatTimerElapsed(activeTimer)}
                </span>
                {activeTimer.startedAt !== null ? (
                  <button
                    type="button"
                    onClick={pauseTaskTimer}
                    className="inline-flex items-center gap-1 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-amber-400"
                  >
                    <Pause className="h-2.5 w-2.5 fill-current" />
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={resumeTaskTimer}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                  >
                    <Play className="h-2.5 w-2.5 fill-current" />
                    Resume
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopTaskTimer}
                  className="inline-flex items-center gap-1 rounded bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-400"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  Stop
                </button>
              </div>
            )}
            {(selectedDayCalendarStatus === "WO" ||
              selectedDayCalendarStatus === "Holiday") &&
              (dailyData?.entries.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => onMarkCompOff(selectedDate)}
                  className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 bg-teal-500/15 px-2.5 py-1 text-xs font-medium text-teal-500 hover:bg-teal-500/25"
                >
                  <Sparkles className="h-3 w-3" />
                  Logged on {selectedDayCalendarStatus} — Mark CO+
                </button>
              )}
          </div>

          <div className="inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDailyScope("date")}
              className={`rounded-md px-3 py-1 font-medium ${
                dailyScope === "date"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)]"
              }`}
            >
              {formatShortDate(selectedDate)} ({dailyData?.entries.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setDailyScope("all")}
              className={`rounded-md px-3 py-1 font-medium ${
                dailyScope === "all"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)]"
              }`}
            >
              All History ({dailyData?.allEntries.length ?? 0})
            </button>
            <button
              type="button"
              onClick={async () => {
                const entries = dailyData?.entries ?? [];
                const done = entries.filter((e) => e.status === "Done");
                const prog = entries.filter((e) => e.status === "Progress");
                const todo = entries.filter((e) => e.status === "Todo");
                const fmtLine = (e: (typeof entries)[number]) =>
                  `• ${e.ticket ? `[${e.ticket}] ` : ""}${e.task}${
                    e.minutes > 0 ? ` (${formatMinutes(e.minutes)})` : ""
                  }${e.comment ? ` — ${e.comment}` : ""}`;
                const sections: string[] = [
                  `📋 Daily Update — ${formatShortDate(selectedDate)} (${formatMinutes(
                    dailyData?.dayTotalMinutes ?? 0
                  )})`,
                ];
                if (done.length) {
                  sections.push("", "✅ Done:", ...done.map(fmtLine));
                }
                if (prog.length) {
                  sections.push("", "🔄 In Progress:", ...prog.map(fmtLine));
                }
                if (todo.length) {
                  sections.push("", "📌 Next / Todo:", ...todo.map(fmtLine));
                }
                if (entries.length === 0) {
                  sections.push("", "• No tasks logged yet.");
                }
                await navigator.clipboard.writeText(sections.join("\n"));
                setBanner(
                  `Copied Standup / EOD summary for ${formatShortDate(selectedDate)}.`
                );
              }}
              className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-500 hover:bg-sky-500/20"
            >
              Copy Standup / EOD
            </button>
            <button
              type="button"
              onClick={exportDailyCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <Download className="h-3.5 w-3.5 text-emerald-500" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => dailyCsvInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <Upload className="h-3.5 w-3.5 text-sky-500" />
              Import CSV
            </button>
            <input
              ref={dailyCsvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleImportDailyCsv}
              className="hidden"
            />
          </div>
        </div>

        {/* Auto-Carryover Banner */}
        {dailyData && dailyData.carryoverCandidates.length > 0 && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-amber-500">
                  Unfinished Tasks from Earlier Days (
                  {dailyData.carryoverCandidates.length})
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Carry over pending/in-progress items to{" "}
                  {formatShortDate(selectedDate)} in one click.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleCarryover(
                    dailyData.carryoverCandidates.map((c) => c.id)
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-400"
              >
                <CopyPlus className="h-3.5 w-3.5" />
                Carry Over All
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {dailyData.carryoverCandidates.slice(0, 8).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleCarryover([c.id])}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-primary)] hover:border-amber-500"
                >
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {formatShortDate(c.date)}
                  </span>
                  <span className="max-w-[220px] truncate font-medium">
                    {c.task}
                  </span>
                  <span className="text-amber-500">+ Today</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Recurring Daily Tasks Bar */}
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowRecurringPanel((v) => !v)}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] hover:text-sky-500"
            >
              <Repeat className="h-3.5 w-3.5 text-indigo-400" />
              <span>Recurring Tasks ({recurringTasks.length})</span>
              {showRecurringPanel ? (
                <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              )}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={recBusy || recurringTasks.length === 0}
                onClick={handleApplyRecurringToday}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Due Today
              </button>
            </div>
          </div>

          {showRecurringPanel && (
            <div className="mt-3 space-y-3 border-t border-[var(--border-main)] pt-3">
              <form
                onSubmit={handleCreateRecurring}
                className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_90px_auto]"
              >
                <input
                  type="text"
                  required
                  placeholder="Recurring task (e.g. Daily Standup, PR Reviews)..."
                  value={recTaskInput}
                  onChange={(e) => setRecTaskInput(e.target.value)}
                  className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  list="jira-ticket-suggestions"
                  placeholder="Ticket (optional)"
                  value={recTicketInput}
                  onChange={(e) => setRecTicketInput(e.target.value)}
                  className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  placeholder="0.5 or 30m"
                  value={recDurationInput}
                  onChange={(e) => setRecDurationInput(e.target.value)}
                  className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={recBusy}
                  className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
                >
                  Save Template
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-[var(--text-muted)]">Weekdays:</span>
                {[
                  { d: 1, l: "Mon" },
                  { d: 2, l: "Tue" },
                  { d: 3, l: "Wed" },
                  { d: 4, l: "Thu" },
                  { d: 5, l: "Fri" },
                  { d: 6, l: "Sat" },
                  { d: 0, l: "Sun" },
                ].map((wd) => {
                  const active = recDaysInput.includes(wd.d);
                  return (
                    <button
                      key={wd.d}
                      type="button"
                      onClick={() =>
                        setRecDaysInput((prev) =>
                          prev.includes(wd.d)
                            ? prev.filter((x) => x !== wd.d)
                            : [...prev, wd.d]
                        )
                      }
                      className={`rounded-md px-2 py-0.5 font-medium transition ${
                        active
                          ? "bg-indigo-500/20 text-indigo-400 ring-1 ring-indigo-500/40"
                          : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      {wd.l}
                    </button>
                  );
                })}
              </div>

              {recurringTasks.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {recurringTasks.map((rt) => (
                    <div
                      key={rt.id}
                      className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs"
                    >
                      <span className="font-medium text-[var(--text-primary)]">
                        {rt.task}
                      </span>
                      {rt.ticket && (
                        <span className="text-[11px] text-sky-500">
                          {rt.ticket}
                        </span>
                      )}
                      {rt.minutes > 0 && (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {formatMinutes(rt.minutes)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteRecurring(rt.id)}
                        className="text-[var(--text-muted)] hover:text-rose-500"
                        title="Delete recurring template"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quick Add Form */}
        <form
          onSubmit={handleAddDaily}
          className="grid grid-cols-1 gap-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[2fr_1fr_115px_100px_1.5fr_auto]"
        >
          <input
            type="text"
            required
            placeholder="Task description..."
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-sky-500"
          />
          <div className="relative">
            <input
              type="text"
              placeholder="Search Jira # or name, or Tag"
              value={newTicket}
              onFocus={() => setShowDailyTicketMenu(true)}
              onBlur={() => setTimeout(() => setShowDailyTicketMenu(false), 150)}
              onChange={(e) => {
                setNewTicket(e.target.value);
                setShowDailyTicketMenu(true);
              }}
              className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-sky-500"
            />
            {showDailyTicketMenu && (jiraTickets.length > 0 || searchingLiveJira) && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-auto rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-1 shadow-xl">
                {searchingLiveJira && (
                  <div className="px-2 py-1.5 text-[11px] text-sky-500">
                    Searching Jira...
                  </div>
                )}
                {matchJiraTickets(newTicket).map((jt) => (
                  <button
                    key={jt.ticket_key}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setNewTicket(jt.ticket_key.replace(/^[A-Z]+-/, ""));
                      if (!newTask.trim()) setNewTask(jt.summary);
                      setShowDailyTicketMenu(false);
                    }}
                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] hover:bg-[var(--bg-hover)]"
                  >
                    <span className="shrink-0 font-semibold text-sky-500">
                      {jt.ticket_key}
                    </span>
                    <span className="truncate text-[var(--text-primary)]">
                      {jt.summary}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <select
            value={newDailyStatus}
            onChange={(e) => setNewDailyStatus(e.target.value as DailyStatus)}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
          >
            {DAILY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Time (30m, 1h)"
            value={newDuration}
            onChange={(e) => setNewDuration(e.target.value)}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-sky-500"
          />
          <input
            type="text"
            placeholder="Comment (optional)"
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </form>

        {/* Daily Bulk Selection Bar */}
        {selectedDailyIds.size > 0 && (() => {
          const selectedRows = dailyRows.filter((r) =>
            selectedDailyIds.has(r.id)
          );
          const unpromotedCount = selectedRows.filter(
            (r) => !r.promoted_worklog_id
          ).length;
          return (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-2 text-xs shadow-sm">
              <span className="font-medium text-[var(--text-primary)]">
                {selectedDailyIds.size} task(s) selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {unpromotedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handlePromoteBulk(selectedRows)}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-1 font-semibold text-white hover:bg-sky-400"
                  >
                    <ArrowRightCircle className="h-3.5 w-3.5" />
                    Push to Worklog ({unpromotedCount})
                  </button>
                )}
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => requestDeleteDaily(selectedRows)}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected ({selectedDailyIds.size})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDailyIds(new Set())}
                  className="rounded-lg border border-[var(--border-main)] px-2.5 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Clear
                </button>
              </div>
            </div>
          );
        })()}

        {/* Daily Worklog Table */}
        <div className="overflow-auto rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-main)] text-[var(--text-muted)]">
              <tr>
                <th className="w-8 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select all daily tasks"
                    checked={
                      dailyRows.length > 0 &&
                      dailyRows.every((r) => selectedDailyIds.has(r.id))
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedDailyIds(new Set(dailyRows.map((r) => r.id)));
                      } else {
                        setSelectedDailyIds(new Set());
                      }
                    }}
                  />
                </th>
                {dailyScope === "all" && <th className="px-3 py-2.5">Date</th>}
                <th className="px-3 py-2.5">Task</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Time</th>
                <th className="px-3 py-2.5">Ticket / Tag</th>
                <th className="px-3 py-2.5">Comment</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {dailyRows.map((row) => {
                const isNumericTicket = /^\d+$/.test(row.ticket.trim());
                return (
                  <tr key={row.id} className="hover:bg-[var(--bg-hover)]">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selectedDailyIds.has(row.id)}
                        onChange={(e) => {
                          const next = new Set(selectedDailyIds);
                          if (e.target.checked) next.add(row.id);
                          else next.delete(row.id);
                          setSelectedDailyIds(next);
                        }}
                      />
                    </td>
                    {dailyScope === "all" && (
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-[var(--text-muted)]">
                        {formatShortDate(row.date)}
                      </td>
                    )}
                    <td className="min-w-[260px] max-w-[420px] px-3 py-2 align-top font-medium text-[var(--text-primary)]">
                      <AutoGrowTextarea
                        key={`daily-task-${row.id}-${row.task}`}
                        defaultValue={row.task}
                        onSave={(val) => {
                          if (val.trim() !== row.task) {
                            void handleUpdateDaily(row.id, { task: val });
                          }
                        }}
                        className="focus:underline"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={row.status}
                        onChange={(e) =>
                          handleUpdateDaily(row.id, {
                            status: e.target.value as DailyStatus,
                          })
                        }
                        className={`cursor-pointer appearance-none rounded-lg border px-2 py-0.5 text-[11px] font-semibold outline-none ${
                          DAILY_STATUS_STYLE[row.status] ??
                          DAILY_STATUS_STYLE.Todo
                        }`}
                      >
                        {DAILY_STATUSES.map((s) => (
                          <option
                            key={s}
                            value={s}
                            className="bg-[var(--bg-card)] text-[var(--text-primary)]"
                          >
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        defaultValue={
                          row.minutes > 0 ? formatMinutes(row.minutes) : ""
                        }
                        placeholder="—"
                        onBlur={(e) => {
                          const curLabel =
                            row.minutes > 0 ? formatMinutes(row.minutes) : "";
                          if (e.target.value.trim() !== curLabel) {
                            handleUpdateDaily(row.id, {
                              duration: e.target.value,
                            });
                          }
                        }}
                        className="w-16 rounded border border-transparent bg-transparent px-1 py-0.5 font-semibold tabular-nums text-sky-500 outline-none focus:border-[var(--border-main)]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          list="jira-ticket-suggestions"
                          defaultValue={row.ticket}
                          onBlur={(e) => {
                            if (e.target.value.trim() !== row.ticket) {
                              handleUpdateDaily(row.id, {
                                ticket: e.target.value,
                              });
                            }
                          }}
                          className="w-24 rounded border border-transparent bg-transparent px-1 py-0.5 text-[var(--text-secondary)] outline-none focus:border-[var(--border-main)]"
                        />
                        {isNumericTicket && (
                          <button
                            type="button"
                            onClick={() =>
                              setModalTicketKey(`WP-${row.ticket.trim()}`)
                            }
                            title={`Inspect WP-${row.ticket.trim()}`}
                            className="text-sky-500 hover:text-sky-400"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="min-w-[200px] max-w-[360px] px-3 py-2 align-top text-[var(--text-muted)]">
                      <AutoGrowTextarea
                        key={`daily-comment-${row.id}-${row.comment}`}
                        defaultValue={row.comment}
                        placeholder="+ comment"
                        onSave={(val) => {
                          if (val.trim() !== row.comment) {
                            void handleUpdateDaily(row.id, {
                              comment: val,
                            });
                          }
                        }}
                        className="focus:text-[var(--text-primary)]"
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {row.date === today && (
                          activeTimer?.id === row.id ? (
                            <div className="inline-flex items-center gap-1">
                              <span
                                className={`font-mono text-[10px] font-semibold tabular-nums ${
                                  activeTimer.startedAt !== null
                                    ? "text-emerald-500"
                                    : "text-amber-500"
                                }`}
                              >
                                {formatTimerElapsed(activeTimer)}
                              </span>
                              {activeTimer.startedAt !== null ? (
                                <button
                                  type="button"
                                  onClick={pauseTaskTimer}
                                  title="Pause timer"
                                  className="inline-flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500 hover:bg-amber-500/25"
                                >
                                  <Pause className="h-2.5 w-2.5 fill-current" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={resumeTaskTimer}
                                  title="Resume timer"
                                  className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500 hover:bg-emerald-500/25"
                                >
                                  <Play className="h-2.5 w-2.5 fill-current" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={stopTaskTimer}
                                title="Stop timer & add elapsed minutes"
                                className="inline-flex items-center gap-0.5 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-500 hover:bg-rose-500/25"
                              >
                                <Square className="h-2.5 w-2.5 fill-current" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startTaskTimer(row)}
                              title="Start task timer"
                              className="inline-flex items-center gap-1 rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-emerald-500/40 hover:text-emerald-500"
                            >
                              <Play className="h-2.5 w-2.5 fill-current" />
                              Timer
                            </button>
                          )
                        )}
                        {!/^[A-Z]+-\d+$/i.test(row.ticket.trim()) &&
                          !/^\d+$/.test(row.ticket.trim()) && (
                            <button
                              type="button"
                              disabled={creatingJiraId === row.id}
                              onClick={() => handleCreateJiraFromDaily(row.id)}
                              title="Create a Jira ticket from this task"
                              className="inline-flex items-center gap-0.5 rounded border border-indigo-500/40 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-500 hover:bg-indigo-500/20 disabled:opacity-50"
                            >
                              {creatingJiraId === row.id ? "..." : "+ Jira"}
                            </button>
                          )}
                        {row.promoted_worklog_id ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                            <CheckCircle2 className="h-3 w-3" />
                            Logged
                          </span>
                        ) : (
                          <>
                            <select
                              aria-label="Duration to promote"
                              value={
                                promoteDurationById[row.id] ??
                                (row.minutes > 0
                                  ? formatMinutes(row.minutes)
                                  : "1h")
                              }
                              onChange={(e) =>
                                setPromoteDurationById((prev) => ({
                                  ...prev,
                                  [row.id]: e.target.value,
                                }))
                              }
                              className="rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1 py-0.5 text-[10px] text-[var(--text-secondary)]"
                            >
                              {["15m", "30m", "1h", "1.5h", "2h", "4h"].map(
                                (d) => (
                                  <option key={d} value={d}>
                                    {d}
                                  </option>
                                )
                              )}
                            </select>
                            <button
                              type="button"
                              onClick={() => handlePromote(row)}
                              title="Promote to Cumulative Worklog"
                              className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-500 hover:bg-sky-500/20"
                            >
                              <ArrowRightCircle className="h-3 w-3" />
                              Worklog
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => requestDeleteDaily([row])}
                          className="p-1 text-[var(--text-muted)] hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {dailyRows.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-8 text-center text-[var(--text-muted)]"
                  >
                    No daily tasks logged for {formatShortDate(selectedDate)}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <datalist id="jira-ticket-suggestions">
            {jiraTickets.map((jt) => (
              <option
                key={jt.ticket_key}
                value={jt.ticket_key.replace(/^[A-Z]+-/, "")}
              >
                {jt.ticket_key} — {jt.summary}
              </option>
            ))}
          </datalist>
        </div>

        {deleteConfirm && deleteConfirm.kind === "daily" && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
            onClick={() => setDeleteConfirm(null)}
          >
            <div
              className="w-full max-w-lg rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Delete {deleteConfirm.rows.length} Daily Worklog Task(s)?
              </h3>
              {deleteConfirm.rows.some((r) => r.promoted_jira_worklog_id) && (
                <p className="mt-1.5 text-xs text-amber-500">
                  {
                    deleteConfirm.rows.filter((r) => r.promoted_jira_worklog_id)
                      .length
                  }{" "}
                  of these task(s) were already pushed to Jira. Choose whether
                  to delete from Jira as well.
                </p>
              )}
              {!deleteConfirm.rows.some((r) => r.promoted_jira_worklog_id) &&
                deleteConfirm.rows.some((r) => r.promoted_worklog_id) && (
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                    Some of these tasks were promoted to Cumulative Worklog.
                  </p>
                )}
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() =>
                    executeDeleteDaily(deleteConfirm.rows, false, false)
                  }
                  className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  Delete Daily Only
                </button>
                {deleteConfirm.rows.some((r) => r.promoted_worklog_id) && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() =>
                      executeDeleteDaily(deleteConfirm.rows, true, false)
                    }
                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    Delete Daily + Worklog
                  </button>
                )}
                {deleteConfirm.rows.some((r) => r.promoted_jira_worklog_id) && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() =>
                      executeDeleteDaily(deleteConfirm.rows, true, true)
                    }
                    className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-50"
                  >
                    {deleting ? "Deleting..." : "Delete Daily + Worklog + Jira"}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

      <JiraTicketModal
          ticketKey={modalTicketKey}
          today={today}
          onClose={() => setModalTicketKey(null)}
          onUpdated={() => {
            void fetchDaily();
            void fetchWorklog();
          }}
        />
      </div>
    );
  }

  // CUMULATIVE WORKLOG VIEW
  return (
    <div className="space-y-4">
      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-500">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="font-semibold">
            ×
          </button>
        </div>
      )}

      {/* Top Controls + 8h Target Progress */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5 text-xs">
            {[
              { key: "entries", label: `Entries (${wlData?.entries.length ?? 0})` },
              {
                key: "tickets",
                label: `By Ticket (${wlData?.ticketSummaries.length ?? 0})`,
              },
              {
                key: "days",
                label: `By Day (${continuousByDayRows.length})`,
              },
              {
                key: "summary",
                label: "Summary",
              },
              {
                key: "audit",
                label: "Timesheet Audit",
              },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() =>
                  setWlView(
                    t.key as
                      | "entries"
                      | "tickets"
                      | "days"
                      | "summary"
                      | "audit"
                  )
                }
                className={`rounded-md px-3 py-1 font-medium ${
                  wlView === t.key
                    ? "bg-sky-500/20 text-sky-500"
                    : "text-[var(--text-muted)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <Clock className="h-3.5 w-3.5 text-sky-500" />
            <span className="text-[var(--text-muted)]">
              {formatShortDate(wlDate)} Total:
            </span>
            <span className="font-semibold text-[var(--text-primary)]">
              {formatMinutes(wlDateTotalMinutes)} /{" "}
              {formatMinutes(wlDateTargetMinutes)}
            </span>
            {wlDateStatus && (
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${ATTENDANCE_BADGE[wlDateStatus]}`}
              >
                {wlDateStatus}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMiniCalendar((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              showMiniCalendar
                ? "border-sky-500/50 bg-sky-500/15 text-sky-500"
                : "border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <CalendarIcon className="h-3.5 w-3.5" />
            {showMiniCalendar ? "Hide Calendar" : "Show Calendar"}
          </button>
          <button
            type="button"
            onClick={handleApplyDailyTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-500 hover:bg-sky-500/25"
          >
            <Plus className="h-3.5 w-3.5" />
            Add DSM (30m) + Jira/Gantt (15m)
          </button>
          <button
            type="button"
            onClick={exportWorklogCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Download className="h-3.5 w-3.5 text-emerald-500" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => wlCsvInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Upload className="h-3.5 w-3.5 text-sky-500" />
            Import CSV
          </button>
          <input
            ref={wlCsvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportWorklogCsv}
            className="hidden"
          />
        </div>
      </div>

      {/* Collapsible Mini-Calendar */}
      {showMiniCalendar && (
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setMiniCalMonth((m) => shiftMonthKeyLocal(m, -1))
                }
                className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {formatMonthLabel(miniCalMonth)}
              </span>
              <button
                type="button"
                onClick={() => setMiniCalMonth((m) => shiftMonthKeyLocal(m, 1))}
                className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <span>Click any date to select it for logging</span>
              <button
                type="button"
                onClick={() => {
                  setMiniCalMonth(today.slice(0, 7));
                  setWlDate(today);
                }}
                className="rounded-md bg-sky-500/15 px-2 py-0.5 font-medium text-sky-500"
              >
                Today
              </button>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="min-w-[440px]">
              <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[10px] font-medium text-[var(--text-muted)]">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: miniCalDays.leading }).map((_, i) => (
              <div key={`mc-b-${i}`} className="h-14" />
            ))}
            {miniCalDays.days.map((d) => {
              const isSelected = d.date === wlDate;
              const isToday = d.date === today;
              const targetMin = getRequiredMinutes(d.attendance, d.date);
              const isMissing =
                targetMin > 0 && d.totalMinutes === 0 && d.date <= today;
              const isMet = targetMin > 0 && d.totalMinutes >= targetMin;
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setWlDate(d.date)}
                  className={`flex h-14 flex-col justify-between rounded-xl border p-1.5 text-left transition ${
                    isSelected
                      ? "border-sky-500 ring-2 ring-sky-500/30 bg-sky-500/10"
                      : isMissing
                        ? "border-rose-500/40 bg-rose-500/5 hover:border-rose-500"
                        : "border-[var(--border-main)] bg-[var(--bg-subtle)] hover:border-sky-500/50"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span
                      className={`font-semibold tabular-nums ${
                        isToday ? "text-sky-500" : "text-[var(--text-primary)]"
                      }`}
                    >
                      {Number(d.date.slice(8, 10))}
                    </span>
                    <span
                      className={`rounded border px-1 py-0 text-[9px] font-medium ${ATTENDANCE_BADGE[d.attendance]}`}
                    >
                      {d.attendance}
                    </span>
                  </div>
                  <div
                    className={`text-[10px] font-semibold tabular-nums ${
                      isMet
                        ? "text-emerald-500"
                        : d.totalMinutes > 0
                          ? "text-amber-500"
                          : isMissing
                            ? "text-rose-500"
                            : "text-[var(--text-muted)]"
                    }`}
                  >
                    {d.totalMinutes > 0 ? formatMinutes(d.totalMinutes) : "0m"}
                    {targetMin > 0 ? ` / ${formatMinutes(targetMin)}` : ""}
                  </div>
                </button>
              );
            })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Worklog Form */}
      <form
        onSubmit={handleAddWorklog}
        className="grid grid-cols-1 gap-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm sm:grid-cols-2 xl:grid-cols-[140px_110px_130px_160px_1.5fr_1fr_auto]"
      >
        <input
          type="date"
          value={wlDate}
          onChange={(e) => setWlDate(e.target.value)}
          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
        />
        <input
          type="text"
          placeholder="15m, 1h, 1.5h"
          value={wlDuration}
          onChange={(e) => setWlDuration(e.target.value)}
          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
        />
        <select
          value={wlType}
          onChange={(e) => setWlType(e.target.value)}
          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-2 text-xs text-[var(--text-primary)]"
        >
          {WORKLOG_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={wlPartner}
          onChange={(e) => setWlPartner(e.target.value)}
          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-2 text-xs text-[var(--text-primary)]"
        >
          {WORKLOG_PARTNERS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <input
          type="text"
          placeholder="Comments / Remarks..."
          value={wlRemarks}
          onChange={(e) => setWlRemarks(e.target.value)}
          className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
        />
        <div className="relative">
          <input
            type="text"
            placeholder="Search Jira # or name, or URL"
            value={wlLink}
            onFocus={() => setShowWlTicketMenu(true)}
            onBlur={() => setTimeout(() => setShowWlTicketMenu(false), 150)}
            onChange={(e) => {
              setWlLink(e.target.value);
              setShowWlTicketMenu(true);
            }}
            className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
          />
          {showWlTicketMenu && jiraTickets.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-auto rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-1 shadow-xl">
              {matchJiraTickets(wlLink).map((jt) => (
                <button
                  key={jt.ticket_key}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setWlLink(jt.url);
                    if (!wlRemarks.trim()) setWlRemarks(jt.summary);
                    setShowWlTicketMenu(false);
                  }}
                  className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] hover:bg-[var(--bg-hover)]"
                >
                  <span className="shrink-0 font-semibold text-sky-500">
                    {jt.ticket_key}
                  </span>
                  <span className="truncate text-[var(--text-primary)]">
                    {jt.summary}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400"
        >
          <Plus className="h-3.5 w-3.5" />
          Log
        </button>
      </form>

      {/* Sub-view 1: Entries (with Search & Period Filter) */}
      {wlView === "entries" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-2.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  placeholder="Search remarks, partner, ticket..."
                  value={entriesSearch}
                  onChange={(e) => setEntriesSearch(e.target.value)}
                  className="w-56 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-sky-500"
                />
              </div>
              <select
                value={entriesTypeFilter}
                onChange={(e) => setEntriesTypeFilter(e.target.value)}
                className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="ALL">All Types</option>
                {WORKLOG_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                value={entriesPeriodFilter}
                onChange={(e) => setEntriesPeriodFilter(e.target.value)}
                className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="ALL">All Periods</option>
                {periodOptions.cycles.map((c) => (
                  <option key={`c-${c}`} value={`cycle:${c}`}>
                    Cycle · {formatMonthLabel(c)}
                  </option>
                ))}
                {periodOptions.months.map((m) => (
                  <option key={`m-${m}`} value={`month:${m}`}>
                    Month · {formatMonthLabel(m)}
                  </option>
                ))}
              </select>
              <select
                value={entriesJiraFilter}
                onChange={(e) =>
                  setEntriesJiraFilter(
                    e.target.value as "ALL" | "PENDING" | "SYNCED"
                  )
                }
                className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="ALL">All Jira States</option>
                <option value="PENDING">Pending Jira</option>
                <option value="SYNCED">Synced to Jira</option>
              </select>
              {(entriesSearch ||
                entriesTypeFilter !== "ALL" ||
                entriesPeriodFilter !== "ALL" ||
                entriesJiraFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={() => {
                    setEntriesSearch("");
                    setEntriesTypeFilter("ALL");
                    setEntriesPeriodFilter("ALL");
                    setEntriesJiraFilter("ALL");
                  }}
                  className="text-xs font-medium text-sky-500 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
              <span>
                Showing{" "}
                <strong className="text-[var(--text-primary)]">
                  {filteredWorklogEntries.length}
                </strong>{" "}
                of {wlData?.entries.length ?? 0} · Total:{" "}
                <strong className="text-sky-500">
                  {formatMinutes(filteredEntriesTotalMinutes)}
                </strong>
              </span>
            </div>
          </div>

          {/* Jira Batch Push Bar */}
          {(() => {
            const allPending = (wlData?.entries ?? []).filter(isJiraPushable);
            const selectedPending = (wlData?.entries ?? []).filter(
              (r) => selectedWlIds.has(r.id) && isJiraPushable(r)
            );
            const dayPending = (wlData?.entries ?? []).filter(
              (r) => r.date === wlDate && isJiraPushable(r)
            );
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-2 text-xs shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Jira Sync:
                  </span>
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-500">
                    {allPending.length} Pending
                  </span>
                  {selectedPending.length > 0 && (
                    <button
                      type="button"
                      disabled={pushingJira}
                      onClick={() =>
                        setJiraPushConfirm({
                          title: `Push ${selectedPending.length} Selected Entry(s) to Jira`,
                          rows: selectedPending,
                        })
                      }
                      className="rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
                    >
                      Push Selected ({selectedPending.length})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pushingJira || dayPending.length === 0}
                    onClick={() =>
                      setJiraPushConfirm({
                        title: `Push ${formatShortDate(wlDate)} (${dayPending.length} Pending) to Jira`,
                        rows: dayPending,
                      })
                    }
                    className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-500 hover:bg-sky-500/25 disabled:opacity-40"
                  >
                    Push {formatShortDate(wlDate)} ({dayPending.length})
                  </button>
                  <button
                    type="button"
                    disabled={pushingJira || allPending.length === 0}
                    onClick={() =>
                      setJiraPushConfirm({
                        title: `Push All Pending (${allPending.length}) to Jira`,
                        rows: allPending,
                      })
                    }
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-500 hover:bg-emerald-500/25 disabled:opacity-40"
                  >
                    Push All Pending ({allPending.length})
                  </button>
                </div>
                {selectedWlIds.size > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() =>
                        requestDeleteWorklog(
                          (wlData?.entries ?? []).filter((r) =>
                            selectedWlIds.has(r.id)
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete Selected ({selectedWlIds.size})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedWlIds(new Set())}
                      className="text-[11px] text-[var(--text-muted)] hover:underline"
                    >
                      Clear selection ({selectedWlIds.size})
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="max-h-[600px] overflow-auto rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)]">
                <tr>
                  <th className="w-8 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select all visible rows"
                      checked={
                        filteredWorklogEntries.length > 0 &&
                        filteredWorklogEntries.every((r) =>
                          selectedWlIds.has(r.id)
                        )
                      }
                      onChange={(e) => {
                        const next = new Set(selectedWlIds);
                        if (e.target.checked) {
                          for (const r of filteredWorklogEntries) {
                            next.add(r.id);
                          }
                        } else {
                          for (const r of filteredWorklogEntries) {
                            next.delete(r.id);
                          }
                        }
                        setSelectedWlIds(next);
                      }}
                    />
                  </th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Day</th>
                  <th className="px-3 py-2.5">Attendance</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Partner</th>
                  <th className="px-3 py-2.5">Remarks</th>
                  <th className="px-3 py-2.5 text-right">Time</th>
                  <th className="px-3 py-2.5">Jira Link</th>
                  <th className="px-3 py-2.5">Jira Sync</th>
                  <th className="px-3 py-2.5 text-right">Day Total</th>
                  <th className="px-3 py-2.5 text-right">Ticket Total</th>
                  <th className="px-3 py-2.5 text-right">Cnt</th>
                  <th className="px-3 py-2.5 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)]">
                {filteredWorklogEntries.map((r) => {
                const att = calendarStatusByDate.get(r.date);
                const dayName = getDayNameFromIso(r.date).name;
                const pushable = isJiraPushable(r);
                return (
                <tr key={r.id} className="hover:bg-[var(--bg-hover)]">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={selectedWlIds.has(r.id)}
                      onChange={(e) => {
                        const next = new Set(selectedWlIds);
                        if (e.target.checked) next.add(r.id);
                        else next.delete(r.id);
                        setSelectedWlIds(next);
                      }}
                      title={
                        pushable
                          ? "Select to push to Jira or delete"
                          : r.jira_worklog_id
                            ? "Synced to Jira (select to delete)"
                            : "Select to delete"
                      }
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-[var(--text-muted)]">
                    {formatShortDate(r.date)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-[var(--text-secondary)]">
                    {dayName}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {att ? (
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${ATTENDANCE_BADGE[att]}`}
                      >
                        {att}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                    {r.type}
                  </td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">
                    {r.partner}
                  </td>
                  <td className="min-w-[260px] max-w-[440px] px-3 py-2 align-top text-[var(--text-primary)]">
                    <AutoGrowTextarea
                      key={`wl-remarks-${r.id}-${r.remarks}`}
                      defaultValue={r.remarks}
                      onSave={(val) => {
                        if (val.trim() !== r.remarks) {
                          void handleUpdateWorklog(r.id, { remarks: val });
                        }
                      }}
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-sky-500">
                    <input
                      type="text"
                      defaultValue={formatMinutes(r.minutes)}
                      onBlur={(e) => {
                        if (
                          e.target.value.trim() !== formatMinutes(r.minutes)
                        ) {
                          handleUpdateWorklog(r.id, {
                            duration: e.target.value,
                          });
                        }
                      }}
                      className="w-16 bg-transparent text-right outline-none"
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        key={`wl-link-${r.id}-${r.link ?? ""}`}
                        list="jira-ticket-suggestions"
                        defaultValue={r.link ? extractTicketKey(r.link) : ""}
                        placeholder="+ ticket"
                        onBlur={(e) => {
                          const next = e.target.value.trim();
                          const prev = r.link ? extractTicketKey(r.link) : "";
                          if (next !== prev) {
                            void handleUpdateWorklog(r.id, { link: next });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.currentTarget.blur();
                          }
                        }}
                        className="w-28 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-main)] focus:border-sky-500 focus:bg-[var(--bg-card)] focus:outline-none"
                      />
                      {r.link && (
                        <button
                          type="button"
                          onClick={() =>
                            setModalTicketKey(extractTicketKey(r.link))
                          }
                          title={`Inspect ${extractTicketKey(r.link)}`}
                          className="text-sky-500 hover:text-sky-400"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.jira_worklog_id ? (
                      <span
                        title={
                          r.jira_synced_at
                            ? `Synced at ${r.jira_synced_at}`
                            : "Synced to Jira"
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500"
                      >
                        ✓ Synced
                      </span>
                    ) : pushable ? (
                      <button
                        type="button"
                        disabled={pushingJira}
                        onClick={() => pushWorklogIdsToJira([r.id])}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-500 hover:bg-amber-500/25 disabled:opacity-40"
                      >
                        Push to Jira
                      </button>
                    ) : (
                      <span className="text-[10px] text-[var(--text-muted)]">
                        —
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                    {formatMinutes(r.dayTotalMinutes)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-emerald-500">
                    {r.link ? formatMinutes(r.ticketTotalMinutes) : "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--text-muted)]">
                    {r.ticketCount || "—"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => requestDeleteWorklog([r])}
                      className="p-1 text-[var(--text-muted)] hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
                );
              })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-view 2: By Ticket (Collapsible Child Rows) */}
      {wlView === "tickets" && (
        <div className="max-h-[600px] overflow-auto rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)]">
              <tr>
                <th className="px-4 py-2.5">Ticket</th>
                <th className="px-4 py-2.5">Description</th>
                <th className="px-4 py-2.5 text-right">Entries</th>
                <th className="px-4 py-2.5 text-right">Total Time</th>
                <th className="px-4 py-2.5">Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {(wlData?.ticketSummaries ?? []).map((t) => {
                const isExpanded = expandedTicketLink === t.link;
                const childEntries = isExpanded
                  ? (wlData?.entries ?? []).filter((e) => e.link === t.link)
                  : [];
                return (
                  <React.Fragment key={t.link}>
                    <tr
                      onClick={() =>
                        setExpandedTicketLink(isExpanded ? null : t.link)
                      }
                      className="cursor-pointer hover:bg-[var(--bg-hover)]"
                    >
                      <td className="px-4 py-2.5 font-semibold text-sky-500 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          )}
                          <span>{t.ticketKey}</span>
                        </div>
                      </td>
                      <td className="max-w-md truncate px-4 py-2.5 text-[var(--text-primary)]" title={t.ticketSummary || ""}>
                        {t.ticketSummary || <span className="text-[var(--text-muted)]">—</span>}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                        {t.count}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-500">
                        {formatMinutes(t.totalMinutes)}
                      </td>
                      <td
                        className="px-4 py-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setModalTicketKey(extractTicketKey(t.link))
                          }
                          className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-sky-500"
                        >
                          {extractTicketKey(t.link) || t.link}
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-[var(--bg-subtle)]">
                        <td colSpan={5} className="px-2 py-2 sm:px-6 sm:py-3">
                          <div className="overflow-auto rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)]">
                            <table className="w-full text-left text-[11px]">
                              <thead className="border-b border-[var(--border-main)] text-[var(--text-muted)]">
                                <tr>
                                  <th className="px-3 py-2">Date</th>
                                  <th className="px-3 py-2">Day</th>
                                  <th className="px-3 py-2">Attendance</th>
                                  <th className="px-3 py-2">Type</th>
                                  <th className="px-3 py-2">Partner</th>
                                  <th className="px-3 py-2">Remarks</th>
                                  <th className="px-3 py-2 text-right">Time</th>
                                  <th className="px-3 py-2 text-right">
                                    Day Total
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--border-main)]">
                                {childEntries.map((ce) => {
                                  const att = calendarStatusByDate.get(ce.date);
                                  return (
                                    <tr key={ce.id}>
                                      <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-[var(--text-primary)]">
                                        {formatShortDate(ce.date)}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5 text-[var(--text-secondary)]">
                                        {getDayNameFromIso(ce.date).name}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5">
                                        {att ? (
                                          <span
                                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${ATTENDANCE_BADGE[att]}`}
                                          >
                                            {att}
                                          </span>
                                        ) : (
                                          "—"
                                        )}
                                      </td>
                                      <td className="px-3 py-1.5 font-medium text-[var(--text-primary)]">
                                        {ce.type}
                                      </td>
                                      <td className="px-3 py-1.5 text-[var(--text-secondary)]">
                                        {ce.partner}
                                      </td>
                                      <td className="px-3 py-1.5 text-[var(--text-primary)]">
                                        {ce.remarks || "—"}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums text-sky-500">
                                        {formatMinutes(ce.minutes)}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-[var(--text-muted)]">
                                        {formatMinutes(ce.dayTotalMinutes)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              </tbody>
            </table>
          </div>
      )}

      {/* Sub-view 4: Sprint / Cycle / Type Summary */}
      {wlView === "summary" && (
        <div className="space-y-4">
          {(() => {
            const entries = wlData?.entries ?? [];
            const totalMins = entries.reduce((s, e) => s + e.minutes, 0);
            const byType = new Map<string, number>();
            for (const e of entries) {
              const tp = e.type || "Other";
              byType.set(tp, (byType.get(tp) ?? 0) + e.minutes);
            }
            const typeRows = Array.from(byType.entries()).sort(
              ([, a], [, b]) => b - a
            );
            const topTickets = (wlData?.ticketSummaries ?? []).slice(0, 6);
            const maxTicketMins = topTickets[0]?.totalMinutes || 1;
            const palette = [
              "bg-sky-500",
              "bg-emerald-500",
              "bg-indigo-500",
              "bg-amber-500",
              "bg-purple-500",
              "bg-rose-500",
            ];
            if (entries.length === 0) return null;
            return (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Time Distribution by Type
                    </h3>
                    <span className="text-xs font-semibold tabular-nums text-sky-500">
                      Total: {formatMinutes(totalMins)}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {typeRows.map(([tp, mins], idx) => {
                      const pct =
                        totalMins > 0 ? Math.round((mins / totalMins) * 100) : 0;
                      return (
                        <div key={tp}>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <span className="font-medium text-[var(--text-primary)]">
                              {tp}
                            </span>
                            <span className="tabular-nums text-[var(--text-muted)]">
                              {formatMinutes(mins)} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                            <div
                              className={`h-full rounded-full ${
                                palette[idx % palette.length]
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Top Tickets by Hours
                    </h3>
                    <span className="text-xs text-[var(--text-muted)]">
                      Top {topTickets.length}
                    </span>
                  </div>
                  {topTickets.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No ticket worklogs yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {topTickets.map((t, idx) => {
                        const pct = Math.round(
                          (t.totalMinutes / maxTicketMins) * 100
                        );
                        return (
                          <div key={t.link}>
                            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                              <span className="truncate font-medium text-[var(--text-primary)]">
                                <span className="font-semibold text-sky-500">
                                  {t.ticketKey}
                                </span>
                                {t.ticketSummary ? ` — ${t.ticketSummary}` : ""}
                              </span>
                              <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                                {formatMinutes(t.totalMinutes)}
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                              <div
                                className={`h-full rounded-full ${
                                  palette[idx % palette.length]
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* By Payment Cycle */}
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-sky-500" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Hours by Payment Cycle
              </h3>
            </div>
            <div className="max-h-[480px] space-y-2.5 overflow-auto">
              {worklogSummaryBreakdowns.cycles.map(([ck, stat]) => (
                <div
                  key={ck}
                  className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold text-[var(--text-primary)]">
                    <span>Cycle · {formatMonthLabel(ck)}</span>
                    <span className="text-sky-500 tabular-nums">
                      {formatMinutes(stat.totalMinutes)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] text-[var(--text-muted)]">
                    {Object.entries(stat.byType)
                      .sort(([, a], [, b]) => b - a)
                      .map(([tp, mins]) => (
                        <span
                          key={tp}
                          className="rounded bg-[var(--bg-card)] px-1.5 py-0.5"
                        >
                          {tp}: <strong>{formatMinutes(mins)}</strong>
                        </span>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* By Sprint */}
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <Clock className="h-4 w-4 text-emerald-500" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Hours by Sprint
              </h3>
            </div>
            <div className="max-h-[480px] space-y-2.5 overflow-auto">
              {worklogSummaryBreakdowns.sprints.map(([sp, stat]) => (
                <div
                  key={sp}
                  className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold text-[var(--text-primary)]">
                    <span>Sprint {sp}</span>
                    <span className="text-emerald-500 tabular-nums">
                      {formatMinutes(stat.totalMinutes)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] text-[var(--text-muted)]">
                    {Object.entries(stat.byType)
                      .sort(([, a], [, b]) => b - a)
                      .map(([tp, mins]) => (
                        <span
                          key={tp}
                          className="rounded bg-[var(--bg-card)] px-1.5 py-0.5"
                        >
                          {tp}: <strong>{formatMinutes(mins)}</strong>
                        </span>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* By Work Type */}
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Breakdown by Type
              </h3>
              <span className="text-xs font-semibold text-sky-500 tabular-nums">
                {formatMinutes(worklogSummaryBreakdowns.grandTotalMinutes)}
              </span>
            </div>
            <div className="space-y-2.5 text-xs">
              {worklogSummaryBreakdowns.types.map(([tp, stat]) => {
                const pct =
                  worklogSummaryBreakdowns.grandTotalMinutes > 0
                    ? Math.round(
                        (stat.totalMinutes /
                          worklogSummaryBreakdowns.grandTotalMinutes) *
                          100
                      )
                    : 0;
                return (
                  <div key={tp}>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-medium text-[var(--text-primary)]">
                        {tp} ({stat.count})
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text-secondary)]">
                        {formatMinutes(stat.totalMinutes)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className="h-full rounded-full bg-sky-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Sub-view 3: By Day (All Continuous Dates + Day Names + Attendance) */}
      {wlView === "days" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
            <span className="text-[var(--text-muted)]">
              Showing all dates including weekends, holidays &amp; unlogged
              weekdays
            </span>
            <button
              type="button"
              onClick={() => setByDayMissingOnly((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                byDayMissingOnly
                  ? "border-rose-500/40 bg-rose-500/15 text-rose-500"
                  : "border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-secondary)]"
              }`}
            >
              {byDayMissingOnly
                ? "Showing Under-Target Only"
                : "Filter: Under Target"}
            </button>
          </div>
          <div className="max-h-[600px] overflow-auto rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Day</th>
                  <th className="px-4 py-2.5">Attendance</th>
                  <th className="px-4 py-2.5 text-right">Entries</th>
                  <th className="px-4 py-2.5 text-right">Logged / Target</th>
                  <th className="w-48 px-4 py-2.5">Target Progress</th>
                  <th className="px-4 py-2.5 text-right">Jira Sync</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)]">
                {continuousByDayRows.map((d) => {
                  const pct =
                    d.targetMinutes > 0
                      ? Math.min(
                          100,
                          Math.round((d.totalMinutes / d.targetMinutes) * 100)
                        )
                      : d.totalMinutes > 0
                        ? 100
                        : 0;
                  const met =
                    d.targetMinutes > 0 && d.totalMinutes >= d.targetMinutes;
                  const isExpanded = expandedDayDate === d.date;
                  const dayAllEntries = (wlData?.entries ?? []).filter(
                    (e) => e.date === d.date
                  );
                  const dayEntries = isExpanded ? dayAllEntries : [];
                  const dayPending = dayAllEntries.filter(isJiraPushable);
                  const daySyncedCount = dayAllEntries.filter((e) =>
                    Boolean(e.jira_worklog_id)
                  ).length;
                  return (
                    <React.Fragment key={d.date}>
                      <tr
                        onClick={() => {
                          setWlDate(d.date);
                          setExpandedDayDate(isExpanded ? null : d.date);
                        }}
                        className={`cursor-pointer hover:bg-[var(--bg-hover)] ${
                          d.isUnderTarget ? "bg-rose-500/5" : ""
                        }`}
                      >
                        <td className="px-4 py-2.5 font-medium tabular-nums text-[var(--text-primary)]">
                          <div className="inline-flex items-center gap-1.5">
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            )}
                            <span>{formatShortDate(d.date)}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                          {d.dayName}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${ATTENDANCE_BADGE[d.attendance]}`}
                          >
                            {d.attendance}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                          {d.entryCount}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                            d.isUnderTarget
                              ? "text-rose-500"
                              : met
                                ? "text-emerald-500"
                                : "text-sky-500"
                          }`}
                        >
                          {formatMinutes(d.totalMinutes)}
                          {d.targetMinutes > 0
                            ? ` / ${formatMinutes(d.targetMinutes)}`
                            : ""}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                            <div
                              className={`h-full rounded-full ${
                                met
                                  ? "bg-emerald-500"
                                  : d.isUnderTarget
                                    ? "bg-rose-500"
                                    : "bg-sky-500"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td
                          className="whitespace-nowrap px-4 py-2.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {dayPending.length > 0 ? (
                            <button
                              type="button"
                              disabled={pushingJira}
                              onClick={() =>
                                setJiraPushConfirm({
                                  title: `Push ${formatShortDate(d.date)} (${dayPending.length} Pending) to Jira`,
                                  rows: dayPending,
                                })
                              }
                              className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-500 hover:bg-amber-500/25 disabled:opacity-40"
                            >
                              Push to Jira ({dayPending.length})
                            </button>
                          ) : daySyncedCount > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
                              ✓ Synced ({daySyncedCount})
                            </span>
                          ) : (
                            <span className="text-[10px] text-[var(--text-muted)]">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[var(--bg-subtle)]">
                          <td colSpan={7} className="px-2 py-2 sm:px-6 sm:py-3">
                            {dayEntries.length === 0 ? (
                              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-3 text-center text-[11px] text-[var(--text-muted)]">
                                No worklog entries logged for{" "}
                                {formatShortDate(d.date)}. Use the form above to
                                log time for this date.
                              </div>
                            ) : (
                              <div className="overflow-auto rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)]">
                                <table className="w-full text-left text-[11px]">
                                  <thead className="border-b border-[var(--border-main)] text-[var(--text-muted)]">
                                    <tr>
                                      <th className="px-3 py-2">Type</th>
                                      <th className="px-3 py-2">Partner</th>
                                      <th className="px-3 py-2">Remarks</th>
                                      <th className="px-3 py-2 text-right">
                                        Time
                                      </th>
                                      <th className="px-3 py-2">Jira Link</th>
                                      <th className="px-3 py-2 text-right">
                                        Ticket Total
                                      </th>
                                      <th className="px-3 py-2 text-right">
                                        Cnt
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[var(--border-main)]">
                                    {dayEntries.map((de) => (
                                      <tr key={de.id}>
                                        <td className="px-3 py-1.5 font-medium text-[var(--text-primary)]">
                                          {de.type}
                                        </td>
                                        <td className="px-3 py-1.5 text-[var(--text-secondary)]">
                                          {de.partner}
                                        </td>
                                        <td className="px-3 py-1.5 text-[var(--text-primary)]">
                                          {de.remarks || "—"}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums text-sky-500">
                                          {formatMinutes(de.minutes)}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-1.5">
                                          {de.link ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setModalTicketKey(
                                                  extractTicketKey(de.link)
                                                )
                                              }
                                              className="inline-flex items-center gap-1 font-medium text-sky-500 hover:underline"
                                            >
                                              {extractTicketKey(de.link)}
                                              <ExternalLink className="h-3 w-3" />
                                            </button>
                                          ) : (
                                            "—"
                                          )}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-emerald-500">
                                          {de.link
                                            ? formatMinutes(
                                                de.ticketTotalMinutes
                                              )
                                            : "—"}
                                        </td>
                                        <td className="px-3 py-1.5 text-right tabular-nums text-[var(--text-muted)]">
                                          {de.ticketCount || "—"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {wlView === "audit" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-indigo-400" />
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Cycle Timesheet Audit (Attendance × Worklog × Jira)
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {auditData
                    ? `${auditData.startDate} to ${auditData.endDate}`
                    : "Reconcile expected attendance hours against local worklogs and Jira synced hours."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="month"
                value={auditMonth}
                onChange={(e) => setAuditMonth(e.target.value)}
                className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              />
              <div className="inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5 text-xs">
                {(["cycle", "calendar"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAuditMode(m)}
                    className={`rounded-md px-2.5 py-1 capitalize ${
                      auditMode === m
                        ? "bg-indigo-500/20 font-medium text-indigo-400"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={fetchAudit}
                disabled={auditLoading}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${auditLoading ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
            </div>
          </div>

          {auditData && (() => {
            const totals = auditData.rows.reduce(
              (acc, r) => {
                acc.required += r.requiredMinutes;
                acc.local += r.localMinutes;
                acc.jira += r.jiraMinutes;
                acc.pending += r.pendingMinutes;
                acc.gap += r.gapMinutes;
                return acc;
              },
              { required: 0, local: 0, jira: 0, pending: 0, gap: 0 }
            );
            return (
              <div className="overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
                <div className="grid grid-cols-2 gap-3 border-b border-[var(--border-main)] bg-[var(--bg-subtle)] p-4 sm:grid-cols-5">
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Required
                    </div>
                    <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatMinutes(totals.required)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Local Logged
                    </div>
                    <div className="text-sm font-semibold tabular-nums text-sky-500">
                      {formatMinutes(totals.local)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Jira Synced
                    </div>
                    <div className="text-sm font-semibold tabular-nums text-emerald-500">
                      {formatMinutes(totals.jira)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Pending Jira
                    </div>
                    <div className="text-sm font-semibold tabular-nums text-amber-500">
                      {formatMinutes(totals.pending)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Unlogged Gap
                    </div>
                    <div
                      className={`text-sm font-semibold tabular-nums ${
                        totals.gap > 0 ? "text-rose-500" : "text-emerald-500"
                      }`}
                    >
                      {formatMinutes(totals.gap)}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5">Day</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">In / Out</th>
                        <th className="px-4 py-2.5 text-right">Required</th>
                        <th className="px-4 py-2.5 text-right">Local</th>
                        <th className="px-4 py-2.5 text-right">Jira</th>
                        <th className="px-4 py-2.5 text-right">Pending</th>
                        <th className="px-4 py-2.5 text-right">Gap</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-main)]">
                      {auditData.rows.map((r) => (
                        <tr
                          key={r.date}
                          className={`hover:bg-[var(--bg-hover)] ${
                            r.gapMinutes > 0 ? "bg-rose-500/5" : ""
                          }`}
                        >
                          <td className="px-4 py-2 font-medium tabular-nums text-[var(--text-primary)]">
                            {formatShortDate(r.date)}
                          </td>
                          <td className="px-4 py-2 text-[var(--text-secondary)]">
                            {r.dayName}
                          </td>
                          <td className="px-4 py-2">
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                ATTENDANCE_BADGE[
                                  r.status as CalendarStatus
                                ] ?? ""
                              }`}
                            >
                              {r.status}
                            </span>
                          </td>
                          <td className="px-4 py-2 tabular-nums text-[var(--text-muted)]">
                            {r.checkIn || r.checkOut
                              ? `${r.checkIn || "—"} · ${r.checkOut || "—"}`
                              : "—"}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                            {formatMinutes(r.requiredMinutes)}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums text-sky-500">
                            {formatMinutes(r.localMinutes)}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums text-emerald-500">
                            {formatMinutes(r.jiraMinutes)}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums text-amber-500">
                            {r.pendingMinutes > 0
                              ? formatMinutes(r.pendingMinutes)
                              : "—"}
                          </td>
                          <td
                            className={`px-4 py-2 text-right font-semibold tabular-nums ${
                              r.gapMinutes > 0
                                ? "text-rose-500"
                                : "text-emerald-500"
                            }`}
                          >
                            {r.gapMinutes > 0
                              ? formatMinutes(r.gapMinutes)
                              : "0h"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}


      <datalist id="jira-ticket-suggestions">
        {jiraTickets.map((jt) => (
          <option key={jt.ticket_key} value={jt.ticket_key}>
            {jt.ticket_key} — {jt.summary}
          </option>
        ))}
      </datalist>

      {jiraPushConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setJiraPushConfirm(null)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {jiraPushConfirm.title}
            </h3>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Total time:{" "}
              <strong className="text-sky-500">
                {formatMinutes(
                  jiraPushConfirm.rows.reduce((s, r) => s + r.minutes, 0)
                )}
              </strong>{" "}
              across {jiraPushConfirm.rows.length} worklog entry(s).
            </p>
            <div className="mt-3 max-h-60 space-y-1.5 overflow-y-auto">
              {jiraPushConfirm.rows.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-sky-500">
                      {extractTicketKey(r.link)}
                    </span>{" "}
                    <span className="text-[var(--text-muted)]">
                      • {formatShortDate(r.date)}
                    </span>
                    <div className="truncate text-[11px] text-[var(--text-secondary)]">
                      {r.remarks || "—"}
                    </div>
                  </div>
                  <span className="ml-2 shrink-0 font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatMinutes(r.minutes)}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setJiraPushConfirm(null)}
                className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pushingJira}
                onClick={() =>
                  pushWorklogIdsToJira(jiraPushConfirm.rows.map((r) => r.id))
                }
                className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
              >
                {pushingJira ? "Pushing to Jira..." : "Confirm & Push to Jira"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteConfirm && deleteConfirm.kind === "worklog" && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setDeleteConfirm(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Delete {deleteConfirm.rows.length} Worklog Entry(s)?
            </h3>
            {deleteConfirm.rows.some((r) => r.jira_worklog_id) && (
              <>
                <p className="mt-1.5 text-xs text-amber-500">
                  {deleteConfirm.rows.filter((r) => r.jira_worklog_id).length} of
                  these entry(s) were already pushed to Jira. Delete from Jira
                  too?
                </p>
                <div className="mt-2.5 max-h-40 space-y-1 overflow-y-auto">
                  {deleteConfirm.rows
                    .filter((r) => r.jira_worklog_id)
                    .map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs"
                      >
                        <span className="font-semibold text-sky-500">
                          {extractTicketKey(r.link)} • {formatShortDate(r.date)}
                        </span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {formatMinutes(r.minutes)}
                        </span>
                      </div>
                    ))}
                </div>
              </>
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => executeDeleteWorklog(deleteConfirm.rows, false)}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                Delete Local Only
              </button>
              {deleteConfirm.rows.some((r) => r.jira_worklog_id) && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => executeDeleteWorklog(deleteConfirm.rows, true)}
                  className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-50"
                >
                  {deleting ? "Deleting..." : "Delete Local + Jira"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <JiraTicketModal
        ticketKey={modalTicketKey}
        today={today}
        onClose={() => setModalTicketKey(null)}
        onUpdated={() => {
          void fetchDaily();
          void fetchWorklog();
        }}
      />
    </div>
  );
}
