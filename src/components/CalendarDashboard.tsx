"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Building2,
  Calendar as CalendarIcon,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Command,
  Download,
  History,
  Layers,
  List,
  LogOut,
  Menu,
  Palette,
  Pencil,
  Printer,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Ticket,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  X,
} from "lucide-react";
import JiraWorkspace from "./JiraWorkspace";
import WorklogWorkspace from "./WorklogWorkspace";
import { ActivityDrawer, ScratchpadDrawer } from "./WorkspaceDrawers";
import { OnboardingWizard } from "./OnboardingWizard";
import { OrgComparisonModal } from "./OrgComparisonModal";
import { AdminDashboardModal } from "./AdminDashboardModal";
import { TeamWorkspaceModal } from "./TeamWorkspaceModal";
import { ProductivityHubModal } from "./ProductivityHubModal";
import type { UserAccessContext } from "@/lib/org";
import {
  addDays,
  computeWorkedHours,
  DEFAULT_REQUIRED_HOURS,
  diffDays,
  evaluateAttendanceFlags,
  formatIsoDate,
  parseTimeToMinutes,
  shiftMonthKey,
  summarizeDays,
} from "@/lib/calendar";
import type {
  AnnualSummary,
  AppTheme,
  CalendarSettings,
  CalendarStatus,
  CompOffCreditInfo,
  ComputedCalendarDay,
  CycleOverlapWarning,
  MonthMode,
  PeriodSummary,
} from "@/lib/calendar";

const STATUS_OPTIONS: CalendarStatus[] = [
  "WFO",
  "WFH",
  "WO",
  "Holiday",
  "Leave",
  "HD",
  "CO+",
  "CO-",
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

function formatMonthLabel(monthKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [y, m] = monthKey.split("-").map(Number);
  return `${MONTH_NAMES[m - 1] ?? m} ${y}`;
}

function formatShortDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${SHORT_MONTHS[m - 1] ?? m} ${y}`;
}

function formatDayMonth(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${SHORT_MONTHS[m - 1] ?? m}`;
}

const HEATMAP_COLORS: Record<CalendarStatus, string> = {
  WFO: "bg-sky-500 text-white",
  WFH: "bg-emerald-500 text-white",
  WO: "bg-slate-400/35 text-[var(--text-secondary)]",
  Holiday: "bg-purple-500 text-white",
  Leave: "bg-rose-500 text-white",
  HD: "bg-amber-500 text-white",
  "CO+": "bg-teal-500 text-white",
  "CO-": "bg-orange-500 text-white",
};

const THEME_OPTIONS: Array<{
  id: AppTheme;
  label: string;
  swatch: string;
}> = [
  { id: "light", label: "Clean Light", swatch: "#f8fafc" },
  { id: "warm", label: "Warm Paper", swatch: "#f7f3eb" },
  { id: "slate", label: "Slate Dark", swatch: "#0f172a" },
  { id: "midnight", label: "Midnight", swatch: "#07090e" },
];

const DARK_STATUS_STYLES: Record<
  CalendarStatus,
  { bg: string; text: string; border: string; label: string }
> = {
  WFO: {
    bg: "bg-sky-500/15",
    text: "text-sky-300",
    border: "border-sky-500/30",
    label: "Work From Office",
  },
  WFH: {
    bg: "bg-emerald-500/15",
    text: "text-emerald-300",
    border: "border-emerald-500/30",
    label: "Work From Home",
  },
  WO: {
    bg: "bg-slate-700/30",
    text: "text-[var(--text-muted)]",
    border: "border-[var(--border-main)]/50",
    label: "Week Off",
  },
  Holiday: {
    bg: "bg-purple-500/15",
    text: "text-purple-300",
    border: "border-purple-500/30",
    label: "Holiday",
  },
  Leave: {
    bg: "bg-rose-500/15",
    text: "text-rose-300",
    border: "border-rose-500/30",
    label: "Leave (-1)",
  },
  HD: {
    bg: "bg-amber-500/15",
    text: "text-amber-300",
    border: "border-amber-500/30",
    label: "Half Day (-0.5)",
  },
  "CO+": {
    bg: "bg-teal-500/20",
    text: "text-teal-300",
    border: "border-teal-500/40",
    label: "Comp-Off Earned (+1)",
  },
  "CO-": {
    bg: "bg-orange-500/15",
    text: "text-orange-300",
    border: "border-orange-500/30",
    label: "Comp-Off Used (-1)",
  },
};

const LIGHT_STATUS_STYLES: Record<
  CalendarStatus,
  { bg: string; text: string; border: string; label: string }
> = {
  WFO: {
    bg: "bg-sky-100",
    text: "text-sky-800",
    border: "border-sky-300",
    label: "Work From Office",
  },
  WFH: {
    bg: "bg-emerald-100",
    text: "text-emerald-800",
    border: "border-emerald-300",
    label: "Work From Home",
  },
  WO: {
    bg: "bg-slate-200/80",
    text: "text-slate-600",
    border: "border-slate-300",
    label: "Week Off",
  },
  Holiday: {
    bg: "bg-purple-100",
    text: "text-purple-800",
    border: "border-purple-300",
    label: "Holiday",
  },
  Leave: {
    bg: "bg-rose-100",
    text: "text-rose-800",
    border: "border-rose-300",
    label: "Leave (-1)",
  },
  HD: {
    bg: "bg-amber-100",
    text: "text-amber-800",
    border: "border-amber-300",
    label: "Half Day (-0.5)",
  },
  "CO+": {
    bg: "bg-teal-100",
    text: "text-teal-800",
    border: "border-teal-300",
    label: "Comp-Off Earned (+1)",
  },
  "CO-": {
    bg: "bg-orange-100",
    text: "text-orange-800",
    border: "border-orange-300",
    label: "Comp-Off Used (-1)",
  },
};

interface ApiResponse {
  today: string;
  todayEntry: ComputedCalendarDay | null;
  todayCycleKey: string;
  activeRange: { startDate: string; endDate: string };
  activeCycleOverridden?: boolean;
  activeCycleOverlaps?: CycleOverlapWarning[];
  mode: MonthMode;
  settings: CalendarSettings;
  days: ComputedCalendarDay[];
  compOffCredits?: CompOffCreditInfo[];
  monthlySummaries: PeriodSummary[];
  cycleSummaries: PeriodSummary[];
  sprintSummaries: PeriodSummary[];
  annualSummaries?: AnnualSummary[];
}

type TabKey = "grid" | "summaries" | "daily" | "worklog" | "jira";
type CalendarViewMode = "grid" | "rows";

export default function CalendarDashboard() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authUser, setAuthUser] = useState<{
    userId: string;
    email: string;
    name: string;
    picture: string;
  } | null>(null);
  const [googleConfigured, setGoogleConfigured] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authDetail, setAuthDetail] = useState<string | null>(null);

  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingDate, setSavingDate] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>("grid");
  const [rightPanelTab, setRightPanelTab] = useState<"overview" | "cycles">(
    "overview"
  );
  const [calendarView, setCalendarView] = useState<CalendarViewMode>("grid");
  const [monthMode, setMonthMode] = useState<MonthMode>("cycle");
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [sliderStartMonth, setSliderStartMonth] = useState<string>("");
  const [sliderEndMonth, setSliderEndMonth] = useState<string>("");

  // Inline note & time editing state (keyed by date)
  const [editingNoteDate, setEditingNoteDate] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [editingTimeDate, setEditingTimeDate] = useState<string | null>(null);

  // Bulk modal state
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkStart, setBulkStart] = useState("");
  const [bulkEnd, setBulkEnd] = useState("");
  const [bulkStatus, setBulkStatus] = useState<CalendarStatus>("Leave");
  const [bulkNote, setBulkNote] = useState("");
  const [bulkSkipWeekends, setBulkSkipWeekends] = useState(true);

  // Settings modal state
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showScratchpad, setShowScratchpad] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [access, setAccess] = useState<UserAccessContext | null>(null);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [showHubModal, setShowHubModal] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [missingCheckoutYesterday, setMissingCheckoutYesterday] = useState<{
    date: string;
    checkIn: string;
    suggestedCheckOut: string;
  } | null>(null);
  const [orgOptions, setOrgOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [deptOptions, setDeptOptions] = useState<
    Array<{ id: string; orgId: string; name: string }>
  >([]);
  const [pendingOrgId, setPendingOrgId] = useState("");
  const [pendingDeptId, setPendingDeptId] = useState("");
  const [showOrgCompare, setShowOrgCompare] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    "general" | "rules" | "integrations" | "backup"
  >("general");
  const [settingsForm, setSettingsForm] = useState<CalendarSettings | null>(
    null
  );
  const [gcalStatus, setGcalStatus] = useState<{
    connected: boolean;
    hasRefreshToken: boolean;
    verified?: boolean;
    calendarCount?: number;
    error?: string;
  } | null>(null);
  const [gcalCalendars, setGcalCalendars] = useState<
    Array<{ id: string; summary: string; primary: boolean }>
  >([]);
  const [gcalSyncMsg, setGcalSyncMsg] = useState<string | null>(null);
  const [gcalBusy, setGcalBusy] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [simLeaves, setSimLeaves] = useState(0);
  const [simWfh, setSimWfh] = useState(0);
  const [simWfo, setSimWfo] = useState(0);
  const [backupBusy, setBackupBusy] = useState(false);
  const backupFileRef = useRef<HTMLInputElement | null>(null);
  const [backupSelected, setBackupSelected] = useState<string[]>([
    "dailyWorklogs",
    "worklogs",
    "calendar",
    "recurringTasks",
    "notes",
    "settings",
  ]);
  const [backupCounts, setBackupCounts] = useState<Record<string, number> | null>(
    null
  );
  const [backupFeedback, setBackupFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [confirmDeleteBackup, setConfirmDeleteBackup] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    parsed: Record<string, unknown>;
  } | null>(null);
  const [worklogRefreshKey, setWorklogRefreshKey] = useState(0);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [showPrintReport, setShowPrintReport] = useState(false);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const notifiedKeysRef = useRef<Set<string>>(new Set());
  const [gcalEventsDate, setGcalEventsDate] = useState<string>(() =>
    formatIsoDate(new Date())
  );
  const [gcalEventsCollapsed, setGcalEventsCollapsed] = useState(false);
  const [gcalEventsLoading, setGcalEventsLoading] = useState(false);
  const [gcalLoggedMinutes, setGcalLoggedMinutes] = useState<number>(0);
  const [gcalHolidays, setGcalHolidays] = useState<
    Array<{ date: string; summary: string; calendarSummary: string }>
  >([]);
  const [gcalHolidaysDismissed, setGcalHolidaysDismissed] = useState(false);
  const [undoDayState, setUndoDayState] = useState<{
    date: string;
    status: CalendarStatus;
    note: string;
    earlyCheckout: boolean;
    lateCheckin: boolean;
    checkIn: string;
    checkOut: string;
    compOffSourceDate: string;
  } | null>(null);
  const [gcalTodayEvents, setGcalTodayEvents] = useState<{
    connected: boolean;
    events: Array<{
      id: string;
      summary: string;
      start: string;
      end: string;
      isAllDay: boolean;
      durationMinutes: number;
      hangoutLink: string;
      htmlLink: string;
      alreadyLogged?: boolean;
    }>;
  }>({ connected: false, events: [] });
  const [loggedEventIds, setLoggedEventIds] = useState<Record<string, boolean>>(
    {}
  );
  const [shiftNowMs, setShiftNowMs] = useState(() => Date.now());

  // Payment Cycle Override modal state
  const [showCycleModal, setShowCycleModal] = useState(false);
  const [cycleStartDraft, setCycleStartDraft] = useState("");
  const [cycleEndDraft, setCycleEndDraft] = useState("");
  const [cyclePreviewOverlaps, setCyclePreviewOverlaps] = useState<
    CycleOverlapWarning[]
  >([]);
  const [cycleError, setCycleError] = useState<string | null>(null);

  // Ledger filter
  const [ledgerFilter, setLedgerFilter] = useState<"active" | "all">("active");

  const [visibleGridMonths, setVisibleGridMonths] = useState<string[]>([]);

  const gridSliderRef = useRef<HTMLDivElement | null>(null);
  const gridCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const summaryCurrentRefs = useRef<Record<string, HTMLTableRowElement | null>>(
    {}
  );
  const prependAdjustRef = useRef<{
    el: HTMLDivElement;
    prevScrollWidth: number;
  } | null>(null);
  const didInitialScrollRef = useRef(false);
  const expandingRef = useRef(false);

  const fetchCalendar = useCallback(
    async (opts?: {
      month?: string;
      mode?: MonthMode;
      sMonth?: string;
      eMonth?: string;
    }) => {
      const m = opts?.month ?? selectedMonth;
      const md = opts?.mode ?? monthMode;
      const sm = opts?.sMonth ?? sliderStartMonth;
      const em = opts?.eMonth ?? sliderEndMonth;
      const params = new URLSearchParams();
      if (m) params.set("month", m);
      params.set("mode", md);
      if (sm) params.set("startMonth", sm);
      if (em) params.set("endMonth", em);

      try {
        const res = await fetch(`/api/calendar?${params.toString()}`, {
          cache: "no-store",
        });
        if (res.status === 401) {
          setAuthUser(null);
          setData(null);
          return;
        }
        const json: ApiResponse = await res.json();
        setData(json);
        setSettingsForm(json.settings);
        const baseMonth =
          md === "cycle" ? json.todayCycleKey : json.today.slice(0, 7);
        setSelectedMonth((prev) => prev || baseMonth);
        setSliderStartMonth((prev) => prev || shiftMonthKey(baseMonth, -2));
        setSliderEndMonth((prev) => prev || shiftMonthKey(baseMonth, 3));
        setBulkStart((prev) => prev || json.today);
        setBulkEnd((prev) => prev || json.today);
      } finally {
        expandingRef.current = false;
        setLoading(false);
      }
    },
    [selectedMonth, monthMode, sliderStartMonth, sliderEndMonth]
  );

  const activeTheme: AppTheme =
    (showSettingsModal ? settingsForm?.theme : data?.settings.theme) ?? "light";
  const STATUS_STYLES =
    activeTheme === "light" || activeTheme === "warm"
      ? LIGHT_STATUS_STYLES
      : DARK_STATUS_STYLES;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", activeTheme);
  }, [activeTheme]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const err = params.get("auth_error");
      const detail = params.get("auth_detail");
      if (err) {
        setAuthError(err);
        if (detail) setAuthDetail(detail);
        params.delete("auth_error");
        params.delete("auth_detail");
        const nextUrl =
          window.location.pathname +
          (params.toString() ? `?${params.toString()}` : "");
        window.history.replaceState({}, "", nextUrl);
      }
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const json = await res.json();
        if (!cancelled) {
          setAuthUser(json.user ?? null);
          setAccess(json.access ?? null);
          setGoogleConfigured(Boolean(json.googleConfigured));
          if (json.user) {
            fetch("/api/productivity", { cache: "no-store" })
              .then((r) => (r.ok ? r.json() : null))
              .then((pj) => {
                if (pj?.missingCheckoutYesterday) {
                  setMissingCheckoutYesterday(pj.missingCheckoutYesterday);
                }
              })
              .catch(() => {});
          }
        }
      } catch {
        if (!cancelled) {
          setAuthUser(null);
        }
      } finally {
        if (!cancelled) {
          setAuthLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!authLoading && authUser) {
      fetchCalendar();
    }
  }, [authLoading, authUser, fetchCalendar]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthUser(null);
    setData(null);
    setLoading(true);
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem("pa_ui_prefs_v1");
      if (!raw) return;
      const prefs = JSON.parse(raw) as {
        calendarView?: CalendarViewMode;
        monthMode?: MonthMode;
        rightPanelTab?: "overview" | "cycles";
        gcalEventsCollapsed?: boolean;
        remindersEnabled?: boolean;
      };
      if (prefs.calendarView === "grid" || prefs.calendarView === "rows") {
        setCalendarView(prefs.calendarView);
      }
      if (prefs.monthMode === "cycle" || prefs.monthMode === "calendar") {
        setMonthMode(prefs.monthMode);
      }
      if (prefs.rightPanelTab === "overview" || prefs.rightPanelTab === "cycles") {
        setRightPanelTab(prefs.rightPanelTab);
      }
      if (typeof prefs.gcalEventsCollapsed === "boolean") {
        setGcalEventsCollapsed(prefs.gcalEventsCollapsed);
      }
      if (typeof prefs.remindersEnabled === "boolean") {
        setRemindersEnabled(prefs.remindersEnabled);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        "pa_ui_prefs_v1",
        JSON.stringify({
          calendarView,
          monthMode,
          rightPanelTab,
          gcalEventsCollapsed,
          remindersEnabled,
        })
      );
    } catch {
      // ignore
    }
  }, [
    calendarView,
    monthMode,
    rightPanelTab,
    gcalEventsCollapsed,
    remindersEnabled,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
        setCmdQuery("");
      } else if (e.key === "Escape") {
        setCmdOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (
      !remindersEnabled ||
      !data ||
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return;
    }
    const checkReminders = () => {
      const now = Date.now();
      const todayIn = data.todayEntry?.checkIn || "";
      const todayOut = data.todayEntry?.checkOut || "";
      if (todayIn && !todayOut) {
        const inMin = parseTimeToMinutes(todayIn);
        if (inMin !== null) {
          const dt = new Date();
          dt.setHours(Math.floor(inMin / 60), inMin % 60, 0, 0);
          const targetMs =
            dt.getTime() + (data.settings.officeHoursLimit ?? 9) * 3600 * 1000;
          const shiftKey = `shift-${data.today}`;
          if (now >= targetMs && !notifiedKeysRef.current.has(shiftKey)) {
            notifiedKeysRef.current.add(shiftKey);
            new Notification("Shift Target Reached", {
              body: `You've completed ${data.settings.officeHoursLimit ?? 9}h today. Ready to Check Out!`,
            });
          }
        }
      }
      if (gcalTodayEvents.connected && gcalEventsDate === data.today) {
        for (const ev of gcalTodayEvents.events) {
          if (ev.isAllDay) continue;
          const startMs = Date.parse(ev.start);
          const diffMin = (startMs - now) / 60000;
          const evKey = `gcal-${ev.id}`;
          if (
            diffMin > 0 &&
            diffMin <= 5 &&
            !notifiedKeysRef.current.has(evKey)
          ) {
            notifiedKeysRef.current.add(evKey);
            new Notification(`Meeting in ${Math.ceil(diffMin)}m`, {
              body: ev.summary,
            });
          }
        }
      }
    };
    checkReminders();
    const id = setInterval(checkReminders, 30_000);
    return () => clearInterval(id);
  }, [remindersEnabled, data, gcalTodayEvents, gcalEventsDate]);

  const updateDayInline = async (
    day: ComputedCalendarDay,
    patch: {
      status?: CalendarStatus;
      note?: string;
      earlyCheckout?: boolean;
      lateCheckin?: boolean;
      checkIn?: string;
      checkOut?: string;
      compOffSourceDate?: string;
    },
    skipUndo?: boolean
  ) => {
    setSavingDate(day.date);
    try {
      if (!skipUndo) {
        setUndoDayState({
          date: day.date,
          status: day.status,
          note: day.note,
          earlyCheckout: day.earlyCheckout,
          lateCheckin: day.lateCheckin,
          checkIn: day.checkIn,
          checkOut: day.checkOut,
          compOffSourceDate: day.compOffSourceDate,
        });
      }

      const nextCheckIn =
        patch.checkIn !== undefined ? patch.checkIn : day.checkIn;
      const nextCheckOut =
        patch.checkOut !== undefined ? patch.checkOut : day.checkOut;

      let nextEarlyCheckout =
        patch.earlyCheckout !== undefined
          ? patch.earlyCheckout
          : day.earlyCheckout;
      let nextLateCheckin =
        patch.lateCheckin !== undefined ? patch.lateCheckin : day.lateCheckin;

      let autoFlagNotice = "";
      if (
        data &&
        (patch.checkIn !== undefined || patch.checkOut !== undefined) &&
        patch.earlyCheckout === undefined &&
        patch.lateCheckin === undefined
      ) {
        const evaluated = evaluateAttendanceFlags(
          nextCheckIn,
          nextCheckOut,
          data.settings
        );
        nextEarlyCheckout = evaluated.earlyCheckout;
        nextLateCheckin = evaluated.lateCheckin;
        const flagged: string[] = [];
        if (nextEarlyCheckout) flagged.push("EC");
        if (nextLateCheckin) flagged.push("LC");
        if (flagged.length > 0) {
          autoFlagNotice = ` (auto-flagged ${flagged.join(" & ")})`;
        }
      }

      await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: day.date,
          status: patch.status ?? day.status,
          note: patch.note !== undefined ? patch.note : day.note,
          earlyCheckout: nextEarlyCheckout,
          lateCheckin: nextLateCheckin,
          checkIn: patch.checkIn,
          checkOut: patch.checkOut,
          compOffSourceDate:
            patch.compOffSourceDate !== undefined
              ? patch.compOffSourceDate
              : day.compOffSourceDate,
        }),
      });
      await fetchCalendar();
      if (!skipUndo) {
        setBannerMsg(
          `Updated ${formatShortDate(day.date)}${autoFlagNotice}.`
        );
      }
    } finally {
      setSavingDate(null);
    }
  };

  const handleUndoDayEdit = async () => {
    if (!undoDayState) return;
    const snap = undoDayState;
    setUndoDayState(null);
    await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snap),
    });
    await fetchCalendar();
    setBannerMsg(`Reverted changes for ${formatShortDate(snap.date)}.`);
  };

  const handleQuickToday = async (status: CalendarStatus) => {
    if (!data || !data.todayEntry) return;
    await updateDayInline(data.todayEntry, { status });
  };

  const saveInlineNote = async (day: ComputedCalendarDay) => {
    const trimmed = noteDraft.trim();
    setEditingNoteDate(null);
    if (trimmed === day.note) return;
    await updateDayInline(day, { note: trimmed });
  };

  const saveBulkRange = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDate("bulk");
    try {
      await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "bulk",
          startDate: bulkStart,
          endDate: bulkEnd,
          status: bulkStatus,
          note: bulkNote,
          skipWeekends: bulkSkipWeekends,
        }),
      });
      setShowBulkModal(false);
      await fetchCalendar();
    } finally {
      setSavingDate(null);
    }
  };

  const fetchTodayGoogleEvents = useCallback(
    async (targetDate?: string) => {
      if (!authUser) return;
      const dateToLoad = targetDate || gcalEventsDate;
      setGcalEventsLoading(true);
      try {
        const res = await fetch(
          `/api/google-calendar/events?date=${encodeURIComponent(dateToLoad)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const json = await res.json();
        setGcalTodayEvents({
          connected: Boolean(json.connected),
          events: Array.isArray(json.events) ? json.events : [],
        });
        if (typeof json.loggedTotalMinutes === "number") {
          setGcalLoggedMinutes(json.loggedTotalMinutes);
        }
      } catch {
        // ignore
      } finally {
        setGcalEventsLoading(false);
      }
    },
    [authUser, gcalEventsDate]
  );

  useEffect(() => {
    if (!authLoading && authUser) {
      fetchTodayGoogleEvents(gcalEventsDate);
    }
  }, [authLoading, authUser, gcalEventsDate, fetchTodayGoogleEvents]);

  useEffect(() => {
    if (!authUser || !data?.activeRange) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/google-calendar/holidays?startDate=${encodeURIComponent(
            data.activeRange.startDate
          )}&endDate=${encodeURIComponent(data.activeRange.endDate)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled && Array.isArray(json.holidays)) {
          setGcalHolidays(json.holidays);
          setGcalHolidaysDismissed(false);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authUser, data?.activeRange.startDate, data?.activeRange.endDate]);

  const applyGoogleHolidays = async (
    holidays: Array<{ date: string; summary: string }>
  ) => {
    if (holidays.length === 0) return;
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "apply_plan",
        entries: holidays.map((h) => ({
          date: h.date,
          status: "Holiday",
          note: h.summary,
        })),
      }),
    });
    if (res.ok) {
      setGcalHolidaysDismissed(true);
      setUndoDayState(null);
      setBannerMsg(`Marked ${holidays.length} Google Holiday(s) on calendar.`);
      await fetchCalendar();
    }
  };

  const logMeetingToWorklog = async (ev: {
    id: string;
    summary: string;
    durationMinutes: number;
    hangoutLink: string;
    htmlLink: string;
  }) => {
    if (!data) return;
    const mins = ev.durationMinutes > 0 ? ev.durationMinutes : 30;
    const res = await fetch("/api/worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: gcalEventsDate,
        type: "Call/Meeting",
        remarks: ev.summary,
        minutes: mins,
        link: ev.htmlLink || ev.hangoutLink || "",
      }),
    });
    if (res.ok) {
      setLoggedEventIds((prev) => ({ ...prev, [ev.id]: true }));
      setGcalLoggedMinutes((prev) => prev + mins);
      setUndoDayState(null);
      setBannerMsg(
        `Logged "${ev.summary}" (${mins}m) to Worklog for ${formatShortDate(gcalEventsDate)}.`
      );
    }
  };

  useEffect(() => {
    if (!showSettingsModal || !authUser) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/google-calendar/status", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) {
          setGcalStatus(json);
          if (json.connected) {
            const calRes = await fetch("/api/google-calendar/calendars", {
              cache: "no-store",
            });
            if (calRes.ok && !cancelled) {
              const calJson = await calRes.json();
              setGcalCalendars(calJson.calendars ?? []);
            }
          }
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showSettingsModal, authUser]);

  const handleTestGoogleCalendar = async () => {
    setGcalBusy(true);
    try {
      const res = await fetch("/api/google-calendar/status?verify=1", {
        cache: "no-store",
      });
      if (res.ok) {
        const json = await res.json();
        setGcalStatus(json);
      }
    } finally {
      setGcalBusy(false);
    }
  };

  const handleDisconnectGoogleCalendar = async () => {
    setGcalBusy(true);
    try {
      const res = await fetch("/api/google-calendar/disconnect", {
        method: "POST",
      });
      if (res.ok) {
        setGcalStatus({ connected: false, hasRefreshToken: false });
        setGcalCalendars([]);
        setGcalSyncMsg(null);
      }
    } finally {
      setGcalBusy(false);
    }
  };

  const handleSyncActivePeriodToGoogle = async () => {
    if (!data) return;
    setGcalBusy(true);
    setGcalSyncMsg(null);
    try {
      const res = await fetch("/api/google-calendar/sync-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate: data.activeRange.startDate,
          endDate: data.activeRange.endDate,
          month: selectedMonth,
          mode: monthMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setGcalSyncMsg(json.error || "Sync failed");
      } else {
        const parts: string[] = [];
        if (json.workspaceCount) {
          parts.push(`${json.workspaceCount} Workspace status`);
        }
        if (json.personalCount) {
          parts.push(`${json.personalCount} Free status badge`);
        }
        if (json.deletedCount) {
          parts.push(`${json.deletedCount} cleared`);
        }
        setGcalSyncMsg(
          `Synced (${parts.join(", ") || "0 changes"}).${
            json.errors?.length ? ` Errors: ${json.errors[0]}` : ""
          }`
        );
      }
    } finally {
      setGcalBusy(false);
    }
  };

  const handlePullFromGoogleCalendar = async () => {
    if (!data) return;
    setGcalBusy(true);
    setGcalSyncMsg(null);
    try {
      const res = await fetch("/api/google-calendar/pull-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate: data.activeRange.startDate,
          endDate: data.activeRange.endDate,
          month: selectedMonth,
          mode: monthMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setGcalSyncMsg(json.error || "Pull failed");
      } else {
        setGcalSyncMsg(
          `Pulled ${json.pulledCount ?? 0} status(es) from Google Calendar.`
        );
        await fetchCalendar();
      }
    } finally {
      setGcalBusy(false);
    }
  };

  const fetchBackupSummary = useCallback(async () => {
    try {
      const res = await fetch("/api/backup?summary=1", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setBackupCounts(json.counts ?? null);
      }
    } catch {
      // ignore summary fetch error
    }
  }, []);

  useEffect(() => {
    if (showSettingsModal && settingsTab === "backup") {
      void fetchBackupSummary();
      setBackupFeedback(null);
      setConfirmDeleteBackup(false);
      setPendingImport(null);
    }
  }, [showSettingsModal, settingsTab, fetchBackupSummary]);

  const handleExportBackup = async () => {
    if (backupSelected.length === 0) return;
    setBackupBusy(true);
    setBackupFeedback(null);
    try {
      const params = new URLSearchParams({
        sections: backupSelected.join(","),
      });
      const res = await fetch(`/api/backup?${params.toString()}`);
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setBackupFeedback({
          type: "error",
          text: json.error || "Failed to export backup",
        });
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const match = cd.match(/filename="([^"]+)"/);
      const filename =
        match?.[1] ||
        `personal-assistant-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        type: "success",
        text: `Exported ${backupSelected.length} section(s) to ${filename}.`,
      });
    } catch (err) {
      setBackupFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Export failed",
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleBackupFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBackupFeedback(null);
    setConfirmDeleteBackup(false);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setBackupFeedback({
          type: "error",
          text: "Invalid JSON backup file.",
        });
        return;
      }
      setPendingImport({
        fileName: file.name,
        parsed: parsed as Record<string, unknown>,
      });
    } catch (err) {
      setBackupFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Invalid JSON backup file",
      });
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!pendingImport || backupSelected.length === 0) return;
    setBackupBusy(true);
    setBackupFeedback(null);
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...pendingImport.parsed,
          sections: backupSelected,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBackupFeedback({
          type: "error",
          text: json.error || "Backup restore failed",
        });
      } else {
        setPendingImport(null);
        setBackupFeedback({
          type: "success",
          text: `Restored & replaced selected sections (${json.entriesCount ?? 0} calendar, ${json.worklogsCount ?? 0} worklogs, ${json.dailyWorklogsCount ?? 0} daily tasks, ${json.recurringTasksCount ?? 0} recurring, ${json.notesCount ?? 0} notes).`,
        });
        setWorklogRefreshKey((k) => k + 1);
        await Promise.all([fetchCalendar(), fetchBackupSummary()]);
      }
    } catch (err) {
      setBackupFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Backup restore failed",
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDeleteSelectedBackup = async () => {
    if (backupSelected.length === 0) return;
    setBackupBusy(true);
    setBackupFeedback(null);
    try {
      const res = await fetch("/api/backup", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sections: backupSelected }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBackupFeedback({
          type: "error",
          text: json.error || "Failed to clear selected data",
        });
      } else {
        setConfirmDeleteBackup(false);
        setUndoDayState(null);
        setBackupFeedback({
          type: "success",
          text: `Cleared ${backupSelected.length} selected section(s).`,
        });
        setWorklogRefreshKey((k) => k + 1);
        await Promise.all([fetchCalendar(), fetchBackupSummary()]);
      }
    } catch (err) {
      setBackupFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to clear data",
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsForm) return;
    setSavingDate("settings");
    try {
      await fetch("/api/calendar/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settingsForm),
      });
      setShowSettingsModal(false);
      await fetchCalendar();
    } finally {
      setSavingDate(null);
    }
  };

  const openCycleModal = () => {
    if (!data) return;
    setCycleStartDraft(data.activeRange.startDate);
    setCycleEndDraft(data.activeRange.endDate);
    setCyclePreviewOverlaps(data.activeCycleOverlaps ?? []);
    setCycleError(null);
    setShowCycleModal(true);
  };

  const checkCycleOverlapsLive = async (start: string, end: string) => {
    setCycleStartDraft(start);
    setCycleEndDraft(end);
    setCycleError(null);
    if (!selectedMonth || !start || !end || start > end) {
      setCyclePreviewOverlaps([]);
      return;
    }
    const res = await fetch(
      `/api/calendar/cycles?cycleKey=${encodeURIComponent(
        selectedMonth
      )}&startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(
        end
      )}`
    );
    if (res.ok) {
      const json = await res.json();
      setCyclePreviewOverlaps(json.overlaps ?? []);
    }
  };

  const saveCycleOverride = async (force = false) => {
    if (!selectedMonth || !cycleStartDraft || !cycleEndDraft) return;
    if (cycleStartDraft > cycleEndDraft) {
      setCycleError("Start date cannot be after end date.");
      return;
    }
    setSavingDate("cycle");
    setCycleError(null);
    try {
      const res = await fetch("/api/calendar/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleKey: selectedMonth,
          startDate: cycleStartDraft,
          endDate: cycleEndDraft,
          force,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCyclePreviewOverlaps(json.overlaps ?? []);
        setCycleError(
          json.error || "Cycle overlaps with an adjacent payment cycle."
        );
        return;
      }
      setShowCycleModal(false);
      setBannerMsg(
        `Updated payment cycle ${selectedMonth} (${cycleStartDraft} → ${cycleEndDraft}).`
      );
      await fetchCalendar();
    } finally {
      setSavingDate(null);
    }
  };

  const resetCycleOverride = async () => {
    if (!selectedMonth) return;
    setSavingDate("cycle");
    try {
      await fetch(
        `/api/calendar/cycles?cycleKey=${encodeURIComponent(selectedMonth)}`,
        { method: "DELETE" }
      );
      setShowCycleModal(false);
      setBannerMsg(`Reset payment cycle ${selectedMonth} to default dates.`);
      await fetchCalendar();
    } finally {
      setSavingDate(null);
    }
  };

  const shiftMonth = (
    current: string,
    delta: number,
    setter: (v: string) => void
  ) => {
    if (!current) return;
    const [y, m] = current.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    const next = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(
      2,
      "0"
    )}`;
    setter(next);
  };

  // Active period days (works for BOTH Calendar Month and Payment Cycle Month)
  const activePeriodDays = useMemo(() => {
    if (!data) return [];
    return data.days.filter(
      (d) =>
        d.date >= data.activeRange.startDate &&
        d.date <= data.activeRange.endDate
    );
  }, [data]);

  const activePeriodSummary = useMemo(() => {
    if (!data || !selectedMonth) return null;
    const list =
      monthMode === "cycle" ? data.cycleSummaries : data.monthlySummaries;
    return list.find((s) => s.label === selectedMonth) ?? null;
  }, [data, selectedMonth, monthMode]);

  const currentSprintSummary = useMemo(() => {
    if (!data || !data.todayEntry) return null;
    const label = `Sprint ${data.todayEntry.sprint}`;
    return data.sprintSummaries.find((s) => s.label === label) ?? null;
  }, [data]);

  const ledgerDays = useMemo(() => {
    if (!data) return [];
    if (ledgerFilter === "all") {
      return [...data.days].reverse();
    }
    const visibleSet = new Set(
      visibleGridMonths.length > 0 ? visibleGridMonths : [selectedMonth]
    );
    const filtered = data.days.filter((d) =>
      monthMode === "cycle"
        ? visibleSet.has(d.paymentCycleKey)
        : visibleSet.has(d.date.slice(0, 7))
    );
    return [...filtered].reverse();
  }, [data, ledgerFilter, visibleGridMonths, selectedMonth, monthMode]);

  const leadingBlanks = useMemo(() => {
    if (activePeriodDays.length === 0) return 0;
    const [y, m, d] = activePeriodDays[0].date.split("-").map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return dow === 0 ? 6 : dow - 1;
  }, [activePeriodDays]);

  // Build continuous list of months in the slider window
  const sliderMonthsList = useMemo(() => {
    if (!sliderStartMonth || !sliderEndMonth) return [];
    const list: string[] = [];
    let cur = sliderStartMonth;
    let guard = 0;
    while (cur <= sliderEndMonth && guard < 36) {
      list.push(cur);
      cur = shiftMonthKey(cur, 1);
      guard++;
    }
    return list;
  }, [sliderStartMonth, sliderEndMonth]);

  // Preserve scroll position when prepending earlier months on the left
  useEffect(() => {
    if (prependAdjustRef.current) {
      const { el, prevScrollWidth } = prependAdjustRef.current;
      const delta = el.scrollWidth - prevScrollWidth;
      if (delta > 0) {
        el.scrollLeft += delta;
      }
      prependAdjustRef.current = null;
    }
  }, [sliderMonthsList, data]);

  // Scroll to current month on first render
  useEffect(() => {
    if (!data || didInitialScrollRef.current || sliderMonthsList.length === 0)
      return;
    const currentKey =
      monthMode === "cycle" ? data.todayCycleKey : data.today.slice(0, 7);
    const card = gridCardRefs.current[currentKey];
    if (card) {
      card.scrollIntoView({ behavior: "auto", inline: "start", block: "nearest" });
      didInitialScrollRef.current = true;
    }
  }, [data, sliderMonthsList, monthMode]);

  const syncVisibleGridMonths = useCallback(() => {
    const container = gridSliderRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const visible: string[] = [];
    for (const mKey of sliderMonthsList) {
      const card = gridCardRefs.current[mKey];
      if (!card) continue;
      const r = card.getBoundingClientRect();
      if (r.right > cRect.left + 40 && r.left < cRect.right - 40) {
        visible.push(mKey);
      }
    }
    if (visible.length > 0) {
      setVisibleGridMonths((prev) =>
        prev.length === visible.length &&
        prev.every((v, i) => v === visible[i])
          ? prev
          : visible
      );
    }
  }, [sliderMonthsList]);

  useEffect(() => {
    if (activeTab === "grid") {
      const id = requestAnimationFrame(() => syncVisibleGridMonths());
      return () => cancelAnimationFrame(id);
    }
    if (activeTab === "summaries") {
      const id = requestAnimationFrame(() => {
        Object.values(summaryCurrentRefs.current).forEach((row) => {
          if (row) {
            row.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        });
      });
      return () => cancelAnimationFrame(id);
    }
  }, [activeTab, sliderMonthsList, syncVisibleGridMonths]);

  const handleSliderScroll = (el: HTMLDivElement | null) => {
    syncVisibleGridMonths();
    if (!el || expandingRef.current || !sliderStartMonth || !sliderEndMonth)
      return;
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 220) {
      expandingRef.current = true;
      setSliderEndMonth((prev) => shiftMonthKey(prev, 2));
    } else if (el.scrollLeft <= 140) {
      expandingRef.current = true;
      prependAdjustRef.current = { el, prevScrollWidth: el.scrollWidth };
      setSliderStartMonth((prev) => shiftMonthKey(prev, -2));
    }
  };

  const scrollToMonthInSlider = (targetMonth: string) => {
    if (!targetMonth) return;
    setSelectedMonth(targetMonth);
    if (sliderStartMonth && targetMonth < sliderStartMonth) {
      setSliderStartMonth(shiftMonthKey(targetMonth, -1));
    }
    if (sliderEndMonth && targetMonth > sliderEndMonth) {
      setSliderEndMonth(shiftMonthKey(targetMonth, 2));
    }
    setTimeout(() => {
      const card = gridCardRefs.current[targetMonth];
      if (card) {
        card.scrollIntoView({
          behavior: "smooth",
          inline: "start",
          block: "nearest",
        });
      }
    }, 80);
  };

  const jumpToCurrentMonth = () => {
    if (!data) return;
    const target =
      monthMode === "cycle" ? data.todayCycleKey : data.today.slice(0, 7);
    scrollToMonthInSlider(target);
  };

  // Live Cycle Breakdown synced to the currently visible months in the slider
  const visibleCyclesBreakdown = useMemo(() => {
    if (!data) return [];
    const activeMonths =
      visibleGridMonths.length > 0
        ? visibleGridMonths
        : sliderMonthsList.slice(0, 2);

    const cycleDaysMap = new Map<string, ComputedCalendarDay[]>();
    for (const d of data.days) {
      const arr = cycleDaysMap.get(d.paymentCycleKey) ?? [];
      arr.push(d);
      cycleDaysMap.set(d.paymentCycleKey, arr);
    }

    const visibleKeys = new Set<string>();
    for (const m of activeMonths) {
      if (monthMode === "cycle") {
        visibleKeys.add(m);
      } else {
        for (const d of data.days) {
          if (d.date.startsWith(m)) {
            visibleKeys.add(d.paymentCycleKey);
          }
        }
      }
    }

    return Array.from(visibleKeys)
      .sort()
      .map((cycleKey) => {
        const cDays = cycleDaysMap.get(cycleKey) ?? [];
        const summary = summarizeDays(cycleKey, cDays);
        const endBalance =
          cDays.length > 0 ? cDays[cDays.length - 1].balance : 0;
        return { cycleKey, summary, endBalance };
      });
  }, [data, visibleGridMonths, sliderMonthsList, monthMode]);

  const calendarStatusByDate = useMemo(() => {
    const map = new Map<string, CalendarStatus>();
    if (data) {
      for (const d of data.days) {
        map.set(d.date, d.status);
      }
    }
    return map;
  }, [data]);

  const dayMetaByDate = useMemo(() => {
    const map = new Map<
      string,
      { status: CalendarStatus; sprint: number; paymentCycleKey: string }
    >();
    if (data) {
      for (const d of data.days) {
        map.set(d.date, {
          status: d.status,
          sprint: d.sprint,
          paymentCycleKey: d.paymentCycleKey,
        });
      }
    }
    return map;
  }, [data]);

  const handleMarkCompOff = async (date: string) => {
    await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, status: "CO+", note: "Worklog Comp-Off" }),
    });
    setBannerMsg(`Marked ${formatShortDate(date)} as CO+ in Calendar.`);
    await fetchCalendar();
  };

  useEffect(() => {
    const id = setInterval(() => setShiftNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const saveTodayShift = async (patch: {
    checkIn?: string;
    checkOut?: string;
  }) => {
    if (!data) return;
    const entry = data.todayEntry;
    const status = entry?.status ?? data.settings.defaultWeekdayStatus;
    const nextCheckIn =
      patch.checkIn !== undefined ? patch.checkIn : (entry?.checkIn ?? "");
    const nextCheckOut =
      patch.checkOut !== undefined ? patch.checkOut : (entry?.checkOut ?? "");
    const evaluated = evaluateAttendanceFlags(
      nextCheckIn,
      nextCheckOut,
      data.settings
    );
    await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: data.today,
        status,
        note: entry?.note ?? "",
        earlyCheckout: evaluated.earlyCheckout,
        lateCheckin: evaluated.lateCheckin,
        ...patch,
      }),
    });
    await fetchCalendar();
  };

  if (!authLoading && !authUser) {
    const authErrorMessage =
      authError === "missing_google_env"
        ? "Google OAuth environment variables are not configured yet."
        : authError === "oauth_cancelled"
        ? "Google sign-in was cancelled."
        : authError === "invalid_state"
        ? "Sign-in session expired. Please try again."
        : authError === "token_exchange_failed"
        ? "Could not complete token exchange with Google. Check your Client ID/Secret and redirect URI."
        : authError === "userinfo_failed"
        ? "Could not load your Google profile."
        : authError
        ? `Sign-in failed (${authError})${authDetail ? `: ${authDetail}` : "."}`
        : null;

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-app)] px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-7 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-lg shadow-sky-500/25">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <h1 className="bg-gradient-to-r from-sky-500 via-indigo-400 to-emerald-400 bg-clip-text text-xl font-bold tracking-tight text-transparent">
                Personal Assistant
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Calendar, Daily Worklogs &amp; Jira Workspace
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              Private Per-User Workspace
            </div>
            <p className="mt-1.5 leading-relaxed text-[var(--text-muted)]">
              Sign in with your Google account to access your own isolated
              calendar, attendance cycles, daily worklogs, and Jira settings.
            </p>
          </div>

          {authErrorMessage && (
            <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-400">
              {authErrorMessage}
            </div>
          )}

          {!googleConfigured && (
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-300">
              <p className="font-semibold">Setup required in .env.local</p>
              <p className="mt-1 leading-relaxed text-amber-200/90">
                Add <code className="font-mono">GOOGLE_CLIENT_ID</code>,{" "}
                <code className="font-mono">GOOGLE_CLIENT_SECRET</code>, and{" "}
                <code className="font-mono">AUTH_SECRET</code> to{" "}
                <code className="font-mono">.env.local</code> (see{" "}
                <code className="font-mono">.env.local.example</code>), then
                restart the server. Authorized redirect URI:{" "}
                <code className="font-mono">
                  http://localhost:3000/api/auth/callback/google
                </code>
              </p>
            </div>
          )}

          <a
            href="/api/auth/google"
            className={`mt-6 flex w-full items-center justify-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
              googleConfigured
                ? "border-[var(--border-main)] bg-white text-slate-900 shadow-sm hover:bg-slate-100"
                : "pointer-events-none border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-muted)] opacity-60"
            }`}
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            Continue with Google
          </a>
        </div>
      </div>
    );
  }

  if (authUser && access && !access.onboardingCompleted) {
    return (
      <OnboardingWizard
        userEmail={authUser.email}
        userName={authUser.name}
        onComplete={async () => {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" });
          const meJson = await meRes.json();
          setAccess(meJson.access ?? null);
          await fetchCalendar();
        }}
      />
    );
  }

  if (authLoading || loading || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-[var(--bg-app)] px-4">
        <div className="relative flex h-20 w-20 items-center justify-center">
          <div className="absolute inset-0 animate-ping rounded-full bg-sky-500/20" />
          <div className="absolute inset-1 animate-spin rounded-full border-2 border-transparent border-t-sky-500 border-r-emerald-400" />
          <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-lg shadow-sky-500/25">
            <Sparkles className="h-7 w-7 animate-pulse" />
          </div>
        </div>
        <div className="text-center">
          <h1 className="bg-gradient-to-r from-sky-500 via-indigo-400 to-emerald-400 bg-clip-text text-xl font-bold tracking-tight text-transparent">
            Personal Assistant
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Syncing your calendar, worklogs &amp; Jira workspace...
          </p>
        </div>
      </div>
    );
  }

  const todayStatus =
    data.todayEntry?.status ?? data.settings.defaultWeekdayStatus;

  const STATUS_ACCENT: Record<CalendarStatus, string> = {
    WFO: "border-l-sky-500",
    WFH: "border-l-emerald-500",
    WO: "border-l-slate-400/60",
    Holiday: "border-l-purple-500",
    Leave: "border-l-rose-500",
    HD: "border-l-amber-500",
    "CO+": "border-l-teal-500",
    "CO-": "border-l-orange-500",
  };

  const ACTIVE_TAB_META: Record<
    TabKey,
    { title: string; subtitle: string }
  > = {
    grid: {
      title: "Calendar & Attendance",
      subtitle: `Auto-scrolling calendar & leave tracker · Cycle ${data.settings.paymentCycleStartDay}th–${data.settings.paymentCycleStartDay - 1 || 31}th`,
    },
    summaries: {
      title: "Attendance Summaries",
      subtitle: "Payment cycle & monthly attendance breakdowns",
    },
    daily: {
      title: "Daily Worklog",
      subtitle: "Plan your day, run live task timers & push to Worklog",
    },
    worklog: {
      title: "Worklog & Insights",
      subtitle: "Entries, ticket totals, daily targets & Jira sync",
    },
    jira: {
      title: "Jira Workspace",
      subtitle: "Manage tickets, reconcile Timesheet & run Sprint Rollover",
    },
  };

  const renderTopShiftPill = () => {
    const checkIn = data.todayEntry?.checkIn || "";
    const checkOut = data.todayEntry?.checkOut || "";
    const officeHours = data.settings.officeHoursLimit ?? 9;
    const limitMs = Math.max(1, officeHours) * 3600 * 1000;
    const nowHm = () => {
      const d = new Date();
      return `${String(d.getHours()).padStart(2, "0")}:${String(
        d.getMinutes()
      ).padStart(2, "0")}`;
    };
    const parseTodayHmMs = (hm: string) => {
      if (!/^\d{2}:\d{2}$/.test(hm)) return null;
      const [hh, mm] = hm.split(":").map(Number);
      const d = new Date();
      d.setHours(hh, mm, 0, 0);
      return d.getTime();
    };
    const inMs = parseTodayHmMs(checkIn);
    const outMs = parseTodayHmMs(checkOut);
    if (!checkIn) {
      return (
        <button
          type="button"
          onClick={() => saveTodayShift({ checkIn: nowHm() })}
          className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:brightness-110"
        >
          <Clock className="h-3.5 w-3.5" />
          Check In ({nowHm()})
        </button>
      );
    }
    const activeEndMs = outMs ?? shiftNowMs;
    const remainingMs =
      inMs !== null ? inMs + limitMs - activeEndMs : limitMs;
    const absSec = Math.floor(Math.abs(remainingMs) / 1000);
    const h = Math.floor(absSec / 3600);
    const m = Math.floor((absSec % 3600) / 60);
    const s = absSec % 60;
    const fmt = `${String(h).padStart(2, "0")}:${String(m).padStart(
      2,
      "0"
    )}:${String(s).padStart(2, "0")}`;
    const done = remainingMs <= 0;

    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1 text-xs">
        <span
          className={`h-2 w-2 rounded-full ${
            outMs
              ? "bg-sky-500"
              : done
                ? "bg-emerald-500"
                : "animate-pulse bg-emerald-500"
          }`}
        />
        <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
          {outMs ? `Out ${checkOut}` : done ? `+${fmt}` : `${fmt} left`}
        </span>
        {!outMs && (
          <button
            type="button"
            onClick={() => saveTodayShift({ checkOut: nowHm() })}
            className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
          >
            Check Out
          </button>
        )}
      </div>
    );
  };

  const isCalendarSection = activeTab === "grid" || activeTab === "summaries";

  return (
    <div className="min-h-screen w-full px-3 py-3 pb-24 sm:px-5 sm:py-4 lg:pb-6">
      {/* Unified Personal Assistant Top Bar */}
      <header className="no-print z-40 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)]/90 px-3 py-2.5 shadow-sm backdrop-blur-md sm:sticky sm:top-2 sm:px-4 xl:flex-nowrap">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowMobileMenu(true)}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-primary)] lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-md shadow-sky-500/20 lg:flex">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="text-[10px] font-bold uppercase tracking-widest text-sky-500">
                Personal Assistant
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <h1 className="text-sm font-semibold tracking-tight text-[var(--text-primary)] sm:text-base">
                {ACTIVE_TAB_META[activeTab].title}
              </h1>
            </div>
            <p className="hidden truncate text-[11px] text-[var(--text-muted)] sm:block">
              {ACTIVE_TAB_META[activeTab].subtitle}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 xl:flex-nowrap">
          <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px]">
            <span className="font-mono font-semibold tabular-nums text-sky-500">
              {new Date(shiftNowMs).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
            {data.todayEntry && (
              <>
                <span className="text-[var(--text-muted)]">·</span>
                <span className="rounded-full bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-500">
                  S{data.todayEntry.sprint}
                </span>
              </>
            )}
          </div>
          {renderTopShiftPill()}
          {isCalendarSection && access?.permissions["attendance.bulk_edit"] !== false && (
            <button
              onClick={() => setShowBulkModal(true)}
              title="Bulk Update Range"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
            >
              <Layers className="h-3.5 w-3.5 text-purple-500" />
              <span className="hidden xl:inline">Bulk</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setCmdOpen(true);
              setCmdQuery("");
            }}
            title="Command Palette (⌘K)"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1.5 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Command className="h-3.5 w-3.5" />
            <span className="hidden xl:inline text-[10px]">⌘K</span>
          </button>
          {isCalendarSection && (
            <button
              type="button"
              onClick={() => setShowPrintReport(true)}
              title="Print Cycle Report (PDF)"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
            >
              <Printer className="h-3.5 w-3.5 text-indigo-500" />
              <span className="hidden 2xl:inline">Report</span>
            </button>
          )}
          <button
            onClick={() => {
              setPendingOrgId(access?.orgId ?? "");
              setPendingDeptId(access?.deptId ?? "");
              fetch("/api/orgs", { cache: "no-store" })
                .then((r) => (r.ok ? r.json() : null))
                .then((j) => {
                  if (j) {
                    setOrgOptions(j.organizations ?? []);
                    setDeptOptions(j.departments ?? []);
                  }
                })
                .catch(() => {});
              setShowSettingsModal(true);
            }}
            title="Settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
          >
            <Settings className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <span className="hidden 2xl:inline">Settings</span>
          </button>
          {authUser && (
            <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] py-1 pl-1.5 pr-1.5">
              {authUser.picture ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={authUser.picture}
                  alt={authUser.name || authUser.email}
                  title={`${authUser.name || authUser.email} (${authUser.email})`}
                  className="h-5 w-5 rounded-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span
                  title={`${authUser.name || authUser.email} (${authUser.email})`}
                  className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-500/20 text-[10px] font-bold text-sky-500"
                >
                  {(authUser.name || authUser.email || "U")
                    .charAt(0)
                    .toUpperCase()}
                </span>
              )}
              <span
                className="hidden max-w-[100px] truncate text-xs font-medium text-[var(--text-primary)] 2xl:inline"
                title={authUser.email}
              >
                {authUser.name || authUser.email}
              </span>
              <button
                onClick={handleLogout}
                title={`Sign out (${authUser.email})`}
                className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-rose-500"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden 2xl:inline">Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {missingCheckoutYesterday && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-400">
          <span>
            Yesterday (<strong>{missingCheckoutYesterday.date}</strong>) has a
            Check-In ({missingCheckoutYesterday.checkIn}) with no Check-Out.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/productivity", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    mode: "fix_yesterday_checkout",
                    date: missingCheckoutYesterday.date,
                    checkOut: missingCheckoutYesterday.suggestedCheckOut,
                  }),
                });
                setMissingCheckoutYesterday(null);
                await fetchCalendar();
              }}
              className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-500"
            >
              Auto-fill {missingCheckoutYesterday.suggestedCheckOut}
            </button>
            <button
              type="button"
              onClick={() => setMissingCheckoutYesterday(null)}
              className="text-[11px] opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {access?.policyNeedsReview && access.orgId && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-2.5 text-xs text-indigo-300">
          <span>
            <strong>{access.orgName || "Organization"}</strong> updated its
            rule template. Review &amp; compare changes against your current
            settings.
          </span>
          <button
            type="button"
            onClick={() => {
              setPendingOrgId(access.orgId ?? "");
              setPendingDeptId(access.deptId ?? "");
              setShowOrgCompare(true);
            }}
            className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
          >
            Review &amp; Compare
          </button>
        </div>
      )}

      {bannerMsg && (
        <div className="animate-pa-fade-up mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <span>{bannerMsg}</span>
          <div className="flex items-center gap-2">
            {undoDayState && (
              <button
                type="button"
                onClick={handleUndoDayEdit}
                className="rounded-md border border-emerald-500/40 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
              >
                Undo
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setBannerMsg(null);
                setUndoDayState(null);
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {isCalendarSection &&
        !gcalHolidaysDismissed &&
        (() => {
          const dayMap = new Map(data.days.map((d) => [d.date, d]));
          const unmarkedHolidays = gcalHolidays.filter((h) => {
            const existing = dayMap.get(h.date);
            return existing && existing.status !== "Holiday";
          });
          if (unmarkedHolidays.length === 0) return null;
          return (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-300">
              <div className="min-w-0">
                <span className="font-semibold text-sky-400">
                  Google Holidays detected:
                </span>{" "}
                {unmarkedHolidays
                  .slice(0, 3)
                  .map((h) => `${formatDayMonth(h.date)} (${h.summary})`)
                  .join(", ")}
                {unmarkedHolidays.length > 3
                  ? ` +${unmarkedHolidays.length - 3} more`
                  : ""}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => applyGoogleHolidays(unmarkedHolidays)}
                  className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500"
                >
                  Apply {unmarkedHolidays.length} Holiday
                  {unmarkedHolidays.length > 1 ? "s" : ""}
                </button>
                <button
                  type="button"
                  onClick={() => setGcalHolidaysDismissed(true)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })()}

      {isCalendarSection &&
        monthMode === "cycle" &&
        data.activeCycleOverlaps &&
        data.activeCycleOverlaps.length > 0 && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <div className="font-semibold text-rose-300">
                  Payment Cycle Overlap Detected ({selectedMonth})
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {data.activeCycleOverlaps.map((o) => (
                    <li key={o.adjacentCycleKey}>{o.message}</li>
                  ))}
                </ul>
              </div>
            </div>
            <button
              type="button"
              onClick={openCycleModal}
              className="shrink-0 rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/30"
            >
              Fix Cycle Dates
            </button>
          </div>
        )}

      {/* App Shell: Left Navigation Rail + Main Workspace */}
      <div className="no-print flex flex-col gap-4 lg:grid lg:grid-cols-[196px_minmax(0,1fr)] lg:items-start">
        {/* Left Navigation Rail (Desktop) */}
        <nav className="hidden flex-col gap-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3 shadow-sm lg:sticky lg:top-[76px] lg:flex">
          <div>
            <div className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Workspace
            </div>
            <div className="flex flex-wrap gap-1 lg:flex-col">
              {[
                { key: "daily", label: "Daily Worklog", icon: CheckSquare },
                { key: "worklog", label: "Worklog", icon: Clock },
                { key: "jira", label: "Jira", icon: Ticket },
              ].map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key as TabKey)}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                    activeTab === key
                      ? "bg-gradient-to-r from-sky-500/20 to-indigo-500/10 text-sky-500 shadow-xs"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[var(--border-main)] pt-3">
            <div className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Attendance &amp; Leave
            </div>
            <div className="flex flex-wrap gap-1 lg:flex-col">
              {[
                { key: "grid", label: "Calendar", icon: CalendarIcon },
                { key: "summaries", label: "Summaries", icon: TrendingUp },
              ].map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key as TabKey)}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                    activeTab === key
                      ? "bg-gradient-to-r from-sky-500/20 to-indigo-500/10 text-sky-500 shadow-xs"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[var(--border-main)] pt-3">
            <div className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Team &amp; Tools
            </div>
            <div className="flex flex-wrap gap-1 lg:flex-col">
              <button
                type="button"
                onClick={() => setShowTeamModal(true)}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Users className="h-4 w-4 shrink-0 text-sky-400" />
                <span>Team &amp; Approvals</span>
              </button>
              <button
                type="button"
                onClick={() => setShowHubModal(true)}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Sparkles className="h-4 w-4 shrink-0 text-amber-400" />
                <span>Smart Hub</span>
              </button>
              <button
                type="button"
                onClick={() => setShowScratchpad(true)}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <StickyNote className="h-4 w-4 shrink-0 text-amber-500" />
                <span>Notes</span>
              </button>
              <button
                type="button"
                onClick={() => setShowActivity(true)}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <History className="h-4 w-4 shrink-0 text-indigo-400" />
                <span>Activity Log</span>
              </button>
              {access?.permissions["admin.access"] && (
                <button
                  type="button"
                  onClick={() => setShowAdminModal(true)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-indigo-400 transition hover:bg-indigo-500/10"
                >
                  <Shield className="h-4 w-4 shrink-0" />
                  <span>Admin</span>
                </button>
              )}
            </div>
          </div>
        </nav>

        {/* Main Content Area (+ Context-Aware Right Sidebar only on Calendar/Summaries) */}
        <div
          className={
            isCalendarSection
              ? "flex min-w-0 flex-col gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_292px] xl:items-start"
              : "min-w-0"
          }
        >
          <div className="min-w-0">
            {/* Today Quick Action Banner (Calendar & Summaries only) */}
            {isCalendarSection && (
              <section className="mb-4 rounded-2xl border border-[var(--border-main)] bg-gradient-to-br from-[var(--bg-card)] via-[var(--bg-card)] to-sky-500/[0.04] p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-sky-500">
                Today · {formatShortDate(data.today)} ({data.todayEntry?.dayName})
              </span>
              {data.todayEntry && (
                <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary)]">
                  Sprint {data.todayEntry.sprint}
                </span>
              )}
              {data.todayEntry && (
                <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary)]">
                  Cycle · {formatMonthLabel(data.todayEntry.paymentCycleKey)}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Status:{" "}
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[todayStatus].bg} ${STATUS_STYLES[todayStatus].text} ${STATUS_STYLES[todayStatus].border}`}
              >
                {todayStatus} — {STATUS_STYLES[todayStatus].label}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                "WFO",
                "WFH",
                "Leave",
                "HD",
                "Holiday",
                "CO+",
                "CO-",
              ] as CalendarStatus[]
            ).map((st) => (
              <button
                key={st}
                disabled={savingDate === data.today}
                onClick={() => handleQuickToday(st)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  todayStatus === st
                    ? `${STATUS_STYLES[st].bg} ${STATUS_STYLES[st].text} ${STATUS_STYLES[st].border}`
                    : "border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:border-[var(--border-main)] hover:text-[var(--text-primary)]"
                }`}
              >
                {st}
              </button>
            ))}
            {data.todayEntry && (
              <>
                <button
                  onClick={() =>
                    updateDayInline(data.todayEntry!, {
                      earlyCheckout: !data.todayEntry!.earlyCheckout,
                    })
                  }
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    data.todayEntry.earlyCheckout
                      ? "border-amber-500/40 bg-amber-500/20 text-amber-300"
                      : "border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  EC
                </button>
                <button
                  onClick={() =>
                    updateDayInline(data.todayEntry!, {
                      lateCheckin: !data.todayEntry!.lateCheckin,
                    })
                  }
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    data.todayEntry.lateCheckin
                      ? "border-pink-500/40 bg-pink-500/20 text-pink-300"
                      : "border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  LC
                </button>
              </>
            )}
          </div>
        </div>
      </section>
            )}

            {/* Calendar Sub-Controls */}
            {activeTab === "grid" && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            {/* Grid / Rows View Switcher */}
            <div className="inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setCalendarView("grid")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  calendarView === "grid"
                    ? "bg-sky-500/20 text-sky-500"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <CalendarIcon className="h-3 w-3" />
                Grid
              </button>
              <button
                type="button"
                onClick={() => setCalendarView("rows")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  calendarView === "rows"
                    ? "bg-sky-500/20 text-sky-500"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <List className="h-3 w-3" />
                Rows
              </button>
            </div>
            <div className="inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] p-0.5 text-xs">
              <button
                onClick={() => setMonthMode("cycle")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  monthMode === "cycle"
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Payment Cycle ({data.settings.paymentCycleStartDay}th–
                {data.settings.paymentCycleStartDay - 1 || 31}th)
              </button>
              <button
                onClick={() => setMonthMode("calendar")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  monthMode === "calendar"
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Calendar Month
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => scrollToMonthInSlider(e.target.value)}
                className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              />
              <button
                type="button"
                onClick={jumpToCurrentMonth}
                className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-500 hover:bg-sky-500/25"
              >
                Current Month
              </button>
            </div>

            <span className="text-xs text-[var(--text-muted)]">
              {formatShortDate(data.activeRange.startDate)} →{" "}
              {formatShortDate(data.activeRange.endDate)}
            </span>
            {monthMode === "cycle" && (
              <button
                type="button"
                onClick={openCycleModal}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition ${
                  data.activeCycleOverridden
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                    : "border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <Pencil className="h-3 w-3" />
                {data.activeCycleOverridden ? "Custom Cycle" : "Edit Cycle"}
              </button>
            )}
          </div>
        )}

      {/* TAB 1: UNIFIED CALENDAR (GRID VIEW OR ROWS/LEDGER VIEW) */}
      {activeTab === "grid" && calendarView === "grid" && (
        <div
          ref={gridSliderRef}
          onScroll={() => handleSliderScroll(gridSliderRef.current)}
          className="flex gap-4 overflow-x-auto pb-2 snap-x"
        >
          {sliderMonthsList.map((mKey) => {
            const mDays =
              monthMode === "cycle"
                ? data.days.filter((d) => d.paymentCycleKey === mKey)
                : data.days.filter((d) => d.date.startsWith(mKey));
            let cardLeading = 0;
            if (mDays.length > 0) {
              const [y, m, d] = mDays[0].date.split("-").map(Number);
              const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
              cardLeading = dow === 0 ? 6 : dow - 1;
            }
            const isActiveCard = mKey === selectedMonth;
            return (
              <section
                key={mKey}
                ref={(el) => {
                  gridCardRefs.current[mKey] = el as HTMLDivElement | null;
                }}
                className={`w-full min-w-full flex-none snap-start rounded-2xl border bg-[var(--bg-card)] p-3.5 transition ${
                  isActiveCard
                    ? "border-sky-500/60"
                    : "border-[var(--border-main)]"
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">
                      {monthMode === "cycle"
                        ? `Cycle · ${formatMonthLabel(mKey)}`
                        : formatMonthLabel(mKey)}
                    </h3>
                    {mDays.length > 0 && (
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {formatShortDate(mDays[0].date)} →{" "}
                        {formatShortDate(mDays[mDays.length - 1].date)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedMonth(mKey)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      isActiveCard
                        ? "bg-sky-500/20 text-sky-500"
                        : "bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {isActiveCard ? "Active in Sidebar" : "Inspect"}
                  </button>
                </div>

                {/* Bento Activity Heatmap Strip */}
                <div className="mb-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      Activity Heatmap
                    </span>
                    <span className="text-[var(--text-muted)]">
                      Click any tile to cycle status
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {mDays.map((day) => {
                      const nextIdx =
                        (STATUS_OPTIONS.indexOf(day.status) + 1) %
                        STATUS_OPTIONS.length;
                      return (
                        <button
                          key={`hm-${day.date}`}
                          type="button"
                          title={`${formatShortDate(day.date)} (${day.dayName}): ${day.status}${day.note ? ` — ${day.note}` : ""}`}
                          onClick={() =>
                            updateDayInline(day, {
                              status: STATUS_OPTIONS[nextIdx],
                            })
                          }
                          className={`h-6 w-6 rounded-md text-[10px] font-semibold tabular-nums transition hover:scale-110 ${
                            HEATMAP_COLORS[day.status]
                          } ${
                            day.date === data.today
                              ? "ring-2 ring-sky-400 ring-offset-1 ring-offset-[var(--bg-subtle)]"
                              : ""
                          }`}
                        >
                          {Number(day.date.slice(8, 10))}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mb-2 hidden grid-cols-[repeat(7,minmax(0,1fr))] gap-1.5 text-center text-xs font-medium text-[var(--text-muted)] md:grid">
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                    <div key={d} className="py-1">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-[repeat(7,minmax(0,1fr))] md:gap-1.5">
                  {Array.from({ length: cardLeading }).map((_, idx) => (
                    <div
                      key={`blank-${mKey}-${idx}`}
                      className="hidden min-h-[124px] min-w-0 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] md:block"
                    />
                  ))}
                  {mDays.map((day) => {
                    const st = STATUS_STYLES[day.status];
                    const isToday = day.date === data.today;
                    const isEditingNote = editingNoteDate === day.date;
                    return (
                      <div
                        key={day.date}
                        className={`pa-card-hover flex min-h-[124px] min-w-0 flex-col justify-between rounded-xl border border-l-[3px] p-2.5 ${
                          STATUS_ACCENT[day.status]
                        } ${
                          isToday
                            ? "border-sky-500/70 ring-2 ring-sky-500/20 bg-sky-500/[0.06]"
                            : "border-[var(--border-main)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-card)] hover:shadow-sm"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1">
                            <span
                              className={`text-xs font-semibold tabular-nums ${
                                isToday
                                  ? "text-sky-500"
                                  : "text-[var(--text-secondary)]"
                              }`}
                            >
                              {formatDayMonth(day.date)}
                            </span>
                            <span className="text-[10px] font-medium text-[var(--text-muted)] md:hidden">
                              {day.dayName.slice(0, 3)}
                            </span>
                            {isToday && (
                              <span className="rounded bg-sky-500 px-1 py-0.2 text-[9px] font-bold uppercase text-white">
                                Today
                              </span>
                            )}
                          </div>
                          <span className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                            S{day.sprint}
                          </span>
                        </div>

                        <div className="my-1.5 flex items-center gap-1">
                          <select
                            aria-label={`Status for ${day.date}`}
                            disabled={savingDate === day.date}
                            value={day.status}
                            onChange={(e) =>
                              updateDayInline(day, {
                                status: e.target.value as CalendarStatus,
                              })
                            }
                            className={`w-full cursor-pointer appearance-none rounded-lg border px-2 py-1 text-center text-[11px] font-semibold outline-none transition ${st.bg} ${st.text} ${st.border}`}
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option
                                key={opt}
                                value={opt}
                                className="bg-[var(--bg-card)] text-[var(--text-primary)]"
                              >
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>

                        {day.status === "CO-" && (() => {
                          const coSources = (data.compOffCredits ?? []).filter(
                            (c) =>
                              c.earnedDate <= day.date &&
                              day.date <= c.expiresDate &&
                              (c.status === "available" ||
                                c.earnedDate === day.compOffSourceDate ||
                                c.usedOnDate === day.date)
                          );
                          return (
                            <div className="mb-1 min-w-0">
                              <select
                                aria-label={`Comp Off+ source for ${day.date}`}
                                value={day.compOffSourceDate}
                                onChange={(e) =>
                                  updateDayInline(day, {
                                    compOffSourceDate: e.target.value,
                                  })
                                }
                                className="w-full min-w-0 max-w-full truncate rounded border border-orange-500/40 bg-orange-500/10 px-1 py-0.5 text-[10px] font-medium text-orange-500 outline-none"
                                title={
                                  day.compOffSourceDate
                                    ? `Redeems CO+ from ${formatShortDate(day.compOffSourceDate)}`
                                    : "Select which Comp Off+ date this CO- redeems"
                                }
                              >
                                <option value="">
                                  {coSources.length > 0
                                    ? `Link CO+ (${coSources.length})`
                                    : "No CO+"}
                                </option>
                                {coSources.map((c) => (
                                  <option
                                    key={c.earnedDate}
                                    value={c.earnedDate}
                                    className="bg-[var(--bg-card)] text-[var(--text-primary)]"
                                  >
                                    CO+ {formatDayMonth(c.earnedDate)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })()}

                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="Early Checkout"
                              onClick={() =>
                                updateDayInline(day, {
                                  earlyCheckout: !day.earlyCheckout,
                                })
                              }
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                day.earlyCheckout
                                  ? "border-amber-500/40 bg-amber-500/20 text-amber-500"
                                  : "border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                              }`}
                            >
                              EC
                            </button>
                            <button
                              type="button"
                              title="Late Check-In"
                              onClick={() =>
                                updateDayInline(day, {
                                  lateCheckin: !day.lateCheckin,
                                })
                              }
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                day.lateCheckin
                                  ? "border-pink-500/40 bg-pink-500/20 text-pink-500"
                                  : "border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                              }`}
                            >
                              LC
                            </button>
                            <button
                              type="button"
                              title="Edit In / Out Time"
                              onClick={() =>
                                setEditingTimeDate(
                                  editingTimeDate === day.date ? null : day.date
                                )
                              }
                              className={`rounded border px-1 py-0.5 text-[10px] ${
                                day.checkIn || day.checkOut
                                  ? "border-sky-500/40 bg-sky-500/15 text-sky-400"
                                  : "border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                              }`}
                            >
                              <Clock className="h-2.5 w-2.5" />
                            </button>
                          </div>
                          <span
                            className="text-[10px] text-[var(--text-muted)]"
                            title={`Leave Bal: ${day.balance} | Valid CO+ avail on this date: ${day.availableCompOffCount}`}
                          >
                            {day.availableCompOffCount > 0
                              ? `CO:${day.availableCompOffCount} · `
                              : ""}
                            Bal {day.balance}
                          </span>
                        </div>

                        {editingTimeDate === day.date ? (
                          <div className="mt-1 grid grid-cols-2 gap-1 rounded border border-[var(--border-main)] bg-[var(--bg-card)] p-1">
                            <input
                              type="time"
                              aria-label={`In time for ${day.date}`}
                              value={day.checkIn}
                              onChange={(e) =>
                                updateDayInline(day, { checkIn: e.target.value })
                              }
                              className="w-full rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1 py-0.5 text-[10px] text-[var(--text-primary)]"
                            />
                            <input
                              type="time"
                              aria-label={`Out time for ${day.date}`}
                              value={day.checkOut}
                              onChange={(e) =>
                                updateDayInline(day, { checkOut: e.target.value })
                              }
                              className="w-full rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1 py-0.5 text-[10px] text-[var(--text-primary)]"
                            />
                          </div>
                        ) : (day.checkIn || day.checkOut) ? (
                          <button
                            type="button"
                            onClick={() => setEditingTimeDate(day.date)}
                            className="mt-1 flex w-full items-center justify-between rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            <span>
                              {day.checkIn || "--:--"}–{day.checkOut || "--:--"}
                            </span>
                            <span>
                              {(() => {
                                const hrs = computeWorkedHours(
                                  day.checkIn,
                                  day.checkOut
                                );
                                return hrs !== null ? `${hrs}h` : "";
                              })()}
                            </span>
                          </button>
                        ) : null}

                        <div className="mt-1.5">
                          {isEditingNote ? (
                            <input
                              autoFocus
                              type="text"
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              onBlur={() => saveInlineNote(day)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  saveInlineNote(day);
                                } else if (e.key === "Escape") {
                                  setEditingNoteDate(null);
                                }
                              }}
                              placeholder="Add note..."
                              className="w-full rounded border border-sky-500/50 bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] text-[var(--text-primary)] outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteDate(day.date);
                                setNoteDraft(day.note);
                              }}
                              className="w-full truncate rounded px-1 py-0.5 text-left text-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                            >
                              {day.note ? day.note : "+ note"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* TAB 1 (ROWS / LEDGER VIEW OF CALENDAR) */}
      {activeTab === "grid" && calendarView === "rows" && (
        <section className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <button
                onClick={() => setLedgerFilter("active")}
                className={`rounded-lg px-2.5 py-1 font-medium ${
                  ledgerFilter === "active"
                    ? "bg-sky-500/20 text-sky-500"
                    : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                }`}
              >
                Visible {monthMode === "cycle" ? "Cycles" : "Months"} (
                {ledgerDays.length} days)
              </button>
              <button
                onClick={() => setLedgerFilter("all")}
                className={`rounded-lg px-2.5 py-1 font-medium ${
                  ledgerFilter === "all"
                    ? "bg-sky-500/20 text-sky-500"
                    : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                }`}
              >
                All History ({data.days.length} days)
              </button>
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Same live data as Grid view — edits auto-save immediately
            </span>
          </div>

          <div className="max-h-[620px] overflow-auto rounded-xl border border-[var(--border-main)]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bg-card)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Day</th>
                  <th className="px-3 py-2.5">Sprint</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">In Time</th>
                  <th className="px-3 py-2.5">Out Time</th>
                  <th className="px-3 py-2.5 text-right">Hours</th>
                  <th className="px-3 py-2.5">Flags</th>
                  <th className="px-3 py-2.5 text-right">CO+ Avail</th>
                  <th className="px-3 py-2.5 text-right">Used</th>
                  <th className="px-3 py-2.5 text-right">Credit</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                  <th className="px-3 py-2.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)]">
                {ledgerDays.map((d) => {
                  const st = STATUS_STYLES[d.status];
                  const isEditingNote = editingNoteDate === d.date;
                  const isToday = d.date === data.today;
                  return (
                    <tr
                      key={d.date}
                      className={`hover:bg-[var(--bg-hover)] ${
                        isToday ? "bg-sky-500/10" : ""
                      }`}
                    >
                      <td className="px-3 py-2 font-medium tabular-nums text-[var(--text-primary)]">
                        <div className="flex items-center gap-1.5">
                          <span>{formatShortDate(d.date)}</span>
                          {isToday && (
                            <span className="rounded bg-sky-500 px-1 py-0.5 text-[9px] font-bold uppercase text-white">
                              Today
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-[var(--text-muted)]">
                        {d.dayName}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        S{d.sprint}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-col gap-1">
                          <select
                            value={d.status}
                            onChange={(e) =>
                              updateDayInline(d, {
                                status: e.target.value as CalendarStatus,
                              })
                            }
                            className={`cursor-pointer appearance-none rounded-lg border px-2 py-0.5 text-[11px] font-semibold outline-none ${st.bg} ${st.text} ${st.border}`}
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option
                                key={opt}
                                value={opt}
                                className="bg-[var(--bg-card)] text-[var(--text-primary)]"
                              >
                                {opt}
                              </option>
                            ))}
                          </select>
                          {d.status === "CO-" && (() => {
                            const coSources = (data.compOffCredits ?? []).filter(
                              (c) =>
                                c.earnedDate <= d.date &&
                                d.date <= c.expiresDate &&
                                (c.status === "available" ||
                                  c.earnedDate === d.compOffSourceDate ||
                                  c.usedOnDate === d.date)
                            );
                            return (
                              <select
                                aria-label={`Comp Off+ source for ${d.date}`}
                                value={d.compOffSourceDate}
                                onChange={(e) =>
                                  updateDayInline(d, {
                                    compOffSourceDate: e.target.value,
                                  })
                                }
                                className="rounded border border-orange-500/40 bg-orange-500/10 px-1.5 py-0.5 text-[10px] text-orange-300 outline-none"
                              >
                                <option value="">
                                  {coSources.length > 0
                                    ? `Select CO+ (${coSources.length})`
                                    : "No CO+ avail"}
                                </option>
                                {coSources.map((c) => (
                                  <option
                                    key={c.earnedDate}
                                    value={c.earnedDate}
                                    className="bg-[var(--bg-card)] text-[var(--text-primary)]"
                                  >
                                    {formatShortDate(c.earnedDate)} (exp {formatShortDate(c.expiresDate)})
                                  </option>
                                ))}
                              </select>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="time"
                          aria-label={`In time for ${d.date}`}
                          value={d.checkIn}
                          onChange={(e) =>
                            updateDayInline(d, { checkIn: e.target.value })
                          }
                          className="rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--text-primary)] outline-none focus:border-sky-500"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="time"
                          aria-label={`Out time for ${d.date}`}
                          value={d.checkOut}
                          onChange={(e) =>
                            updateDayInline(d, { checkOut: e.target.value })
                          }
                          className="rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--text-primary)] outline-none focus:border-sky-500"
                        />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {(() => {
                          const hrs = computeWorkedHours(d.checkIn, d.checkOut);
                          return hrs !== null ? `${hrs}h` : "—";
                        })()}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateDayInline(d, {
                                earlyCheckout: !d.earlyCheckout,
                              })
                            }
                            className={`rounded border px-1.5 py-0.5 text-[10px] ${
                              d.earlyCheckout
                                ? "border-amber-500/40 bg-amber-500/20 text-amber-300"
                                : "border-[var(--border-main)] text-[var(--text-muted)]"
                            }`}
                          >
                            EC
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateDayInline(d, {
                                lateCheckin: !d.lateCheckin,
                              })
                            }
                            className={`rounded border px-1.5 py-0.5 text-[10px] ${
                              d.lateCheckin
                                ? "border-pink-500/40 bg-pink-500/20 text-pink-300"
                                : "border-[var(--border-main)] text-[var(--text-muted)]"
                            }`}
                          >
                            LC
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums text-teal-400">
                        {d.availableCompOffCount}
                      </td>
                      <td className="px-3 py-2 text-right text-rose-300">
                        {d.leaveUsed > 0 ? d.leaveUsed : "—"}
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-300">
                        {d.leaveCredit > 0 ? d.leaveCredit : "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-[var(--text-primary)]">
                        {d.balance}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-muted)]">
                        {isEditingNote ? (
                          <input
                            autoFocus
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            onBlur={() => saveInlineNote(d)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") saveInlineNote(d);
                              if (e.key === "Escape") setEditingNoteDate(null);
                            }}
                            className="w-full rounded border border-sky-500/50 bg-[var(--bg-card)] px-2 py-0.5 text-xs text-[var(--text-primary)] outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteDate(d.date);
                              setNoteDraft(d.note);
                            }}
                            className="w-full text-left hover:text-[var(--text-primary)]"
                          >
                            {d.note || "+ Add note"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: SUMMARIES (ANNUAL, PAYMENT CYCLE, CALENDAR MONTH, SPRINTLY) */}
      {activeTab === "summaries" && (
        <div className="space-y-6">
          {data.annualSummaries && data.annualSummaries.length > 0 && (
            <section className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Annual Attendance &amp; Leave Carry-Forward
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Max carry-forward: {data.settings.maxLeaveCarryForward ?? 24}{" "}
                    leaves ·{" "}
                    {data.settings.annualCycleUsePayoutCycle
                      ? "Aligned with Payout Cycle"
                      : "Calendar Year"}
                  </p>
                </div>
              </div>
              <div className="overflow-auto rounded-xl border border-[var(--border-main)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-3 py-2">Annual Cycle</th>
                      <th className="px-3 py-2">Period</th>
                      <th className="px-3 py-2 text-right">Opening</th>
                      <th className="px-3 py-2 text-right">Credited</th>
                      <th className="px-3 py-2 text-right">Used</th>
                      <th className="px-3 py-2 text-right">Closing</th>
                      <th className="px-3 py-2 text-right">Carry Fwd</th>
                      <th className="px-3 py-2 text-right">Lapsed</th>
                      <th className="px-3 py-2 text-right">WFO %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)]">
                    {data.annualSummaries.map((a) => {
                      const isCurrent = a.label === data.todayEntry?.annualCycleKey;
                      return (
                        <tr
                          key={a.label}
                          className={
                            isCurrent
                              ? "bg-sky-500/10"
                              : "hover:bg-[var(--bg-hover)]"
                          }
                        >
                          <td className="px-3 py-2 font-semibold text-[var(--text-primary)]">
                            {a.label}
                            {isCurrent && (
                              <span className="ml-1.5 rounded bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                                Current
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-[var(--text-muted)]">
                            {formatShortDate(a.startDate)} –{" "}
                            {formatShortDate(a.endDate)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                            {a.openingBalance}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-emerald-400">
                            +{a.creditedTotal}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-rose-400">
                            -{a.leaveUsedTotal}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                            {a.closingBalance}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums text-sky-400">
                            {a.carriedForward}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-amber-400">
                            {a.lapsedLeaves > 0 ? a.lapsedLeaves : "—"}
                          </td>
                          <td className="px-3 py-2 text-right font-medium tabular-nums text-[var(--text-primary)]">
                            {a.wfoRate}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {[
            {
              key: "cycle",
              title: "Payment Cycle Summary",
              rows: data.cycleSummaries,
              currentLabel: data.todayCycleKey,
            },
            {
              key: "month",
              title: "Calendar Month Summary",
              rows: data.monthlySummaries,
              currentLabel: data.today.slice(0, 7),
            },
            {
              key: "sprint",
              title: "Sprintly Summary",
              rows: data.sprintSummaries,
              currentLabel: data.todayEntry
                ? `Sprint ${data.todayEntry.sprint}`
                : "",
            },
          ].map((block) => (
            <section
              key={block.title}
              className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm"
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {block.title}
                </h2>
                {block.currentLabel && (
                  <button
                    type="button"
                    onClick={() =>
                      summaryCurrentRefs.current[block.key]?.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                      })
                    }
                    className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-500 hover:bg-sky-500/25"
                  >
                    Focus Current
                  </button>
                )}
              </div>
              <div className="max-h-[540px] overflow-auto rounded-xl border border-[var(--border-main)]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[var(--bg-card)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-2 py-2">Period</th>
                      <th className="px-2 py-2 text-right">WFO</th>
                      <th className="px-2 py-2 text-right">WFH</th>
                      <th className="px-2 py-2 text-right">Lv</th>
                      <th className="px-2 py-2 text-right">EC</th>
                      <th className="px-2 py-2 text-right">LC</th>
                      <th className="px-2 py-2 text-right">WFO%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)]">
                    {block.rows.map((r) => {
                      const isCurrent = r.label === block.currentLabel;
                      return (
                        <tr
                          key={r.label}
                          ref={(el) => {
                            if (isCurrent) {
                              summaryCurrentRefs.current[block.key] = el;
                            }
                          }}
                          className={
                            isCurrent
                              ? "bg-sky-500/15 ring-1 ring-inset ring-sky-500/50"
                              : "hover:bg-[var(--bg-hover)]"
                          }
                        >
                          <td className="px-2 py-2 font-medium text-[var(--text-primary)]">
                            <div className="flex items-center gap-1.5">
                              <span>{formatMonthLabel(r.label)}</span>
                              {isCurrent && (
                                <span className="rounded bg-sky-500 px-1 py-0.5 text-[9px] font-bold uppercase text-white">
                                  Current
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right font-medium text-sky-500">
                            {r.WFO}
                          </td>
                          <td className="px-2 py-2 text-right font-medium text-emerald-500">
                            {r.WFH}
                          </td>
                          <td className="px-2 py-2 text-right font-medium text-rose-500">
                            {r.leaveUsedTotal}
                          </td>
                          <td className="px-2 py-2 text-right font-medium text-amber-500">
                            {r.earlyCheckout}
                          </td>
                          <td className="px-2 py-2 text-right font-medium text-pink-500">
                            {r.lateCheckin}
                          </td>
                          <td className="px-2 py-2 text-right font-semibold text-[var(--text-primary)]">
                            {r.wfoRate}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          </div>
        </div>
      )}
      {/* TAB 3: DAILY WORKLOG & TAB 4: CUMULATIVE WORKLOG */}
      {(activeTab === "daily" || activeTab === "worklog") && (
        <div key={activeTab} className="animate-pa-fade-up">
          <WorklogWorkspace
            key={worklogRefreshKey}
            mode={activeTab === "daily" ? "daily" : "cumulative"}
            today={data.today}
            calendarStatusByDate={calendarStatusByDate}
            dayMetaByDate={dayMetaByDate}
            requiredHoursByStatus={
              data.settings.requiredHoursByStatus ?? DEFAULT_REQUIRED_HOURS
            }
            onMarkCompOff={handleMarkCompOff}
            permissions={access?.permissions}
          />
        </div>
      )}

      {/* TAB 5: JIRA CLOUD INTEGRATION */}
      {activeTab === "jira" && (
        <JiraWorkspace
          today={data.today}
          calendarStatusByDate={calendarStatusByDate}
          dayMetaByDate={dayMetaByDate}
          requiredHoursByStatus={
            data.settings.requiredHoursByStatus ?? DEFAULT_REQUIRED_HOURS
          }
        />
      )}
        </div>

        {/* STICKY RIGHT SIDEBAR (Calendar & Summaries only) */}
        {isCalendarSection && (
        <aside className="space-y-3 xl:sticky xl:top-[76px]">
          <div className="inline-flex w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-1 text-xs shadow-sm">
            <button
              type="button"
              onClick={() => setRightPanelTab("overview")}
              className={`flex-1 rounded-lg px-3 py-1.5 font-medium transition ${
                rightPanelTab === "overview"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setRightPanelTab("cycles")}
              className={`flex-1 rounded-lg px-3 py-1.5 font-medium transition ${
                rightPanelTab === "cycles"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Visible Cycles ({visibleCyclesBreakdown.length})
            </button>
          </div>

          {rightPanelTab === "overview" && (
          <div className="space-y-3">
            {gcalTodayEvents.connected && (
              <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setGcalEventsCollapsed((prev) => !prev)}
                    className="flex items-center gap-1.5 text-left text-xs font-semibold text-[var(--text-primary)] hover:text-sky-400"
                  >
                    {gcalEventsCollapsed ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    ) : (
                      <ChevronUp className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    )}
                    <span>
                      {gcalEventsDate === data.today
                        ? "Today's Google Calendar"
                        : `Google Calendar (${formatDayMonth(gcalEventsDate)})`}
                    </span>
                    <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-400">
                      {gcalTodayEvents.events.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fetchTodayGoogleEvents(gcalEventsDate)}
                    className="text-[10px] font-medium text-sky-400 hover:text-sky-300"
                  >
                    {gcalEventsLoading ? "Loading..." : "Refresh"}
                  </button>
                </div>

                {!gcalEventsCollapsed && (
                  <>
                    <div className="mt-2.5 flex items-center gap-1">
                      <button
                        type="button"
                        title="Previous day"
                        onClick={() =>
                          setGcalEventsDate((d) => addDays(d, -1))
                        }
                        className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="date"
                        aria-label="Google Calendar events date"
                        value={gcalEventsDate}
                        onChange={(e) => {
                          if (e.target.value) setGcalEventsDate(e.target.value);
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1 text-[11px] text-[var(--text-primary)] outline-none focus:border-sky-500"
                      />
                      <button
                        type="button"
                        title="Next day"
                        onClick={() => setGcalEventsDate((d) => addDays(d, 1))}
                        className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                      {gcalEventsDate !== data.today && (
                        <button
                          type="button"
                          onClick={() => setGcalEventsDate(data.today)}
                          className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-400 hover:bg-sky-500/25"
                        >
                          Today
                        </button>
                      )}
                    </div>

                    {gcalTodayEvents.events.length === 0 ? (
                      <p className="mt-2.5 text-[11px] text-[var(--text-muted)]">
                        No meetings or events scheduled for{" "}
                        {formatShortDate(gcalEventsDate)}.
                      </p>
                    ) : (
                      <div className="mt-2.5 max-h-64 space-y-2 overflow-y-auto pr-0.5">
                        {gcalTodayEvents.events.map((ev) => {
                          const timeLabel = ev.isAllDay
                            ? "All day"
                            : `${new Date(ev.start).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}–${new Date(ev.end).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}`;
                          return (
                            <div
                              key={ev.id}
                              className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-2.5"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {ev.summary}
                                </p>
                                <p className="mt-0.5 text-[10px] tabular-nums text-[var(--text-muted)]">
                                  {timeLabel}
                                  {ev.durationMinutes > 0
                                    ? ` · ${ev.durationMinutes}m`
                                    : ""}
                                </p>
                              </div>
                              <div className="mt-2 flex items-center gap-1.5">
                                {ev.hangoutLink && (
                                  <a
                                    href={ev.hangoutLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-400 hover:bg-sky-500/25"
                                  >
                                    Join
                                  </a>
                                )}
                                <button
                                  type="button"
                                  disabled={
                                    Boolean(ev.alreadyLogged) ||
                                    Boolean(loggedEventIds[ev.id])
                                  }
                                  onClick={() => logMeetingToWorklog(ev)}
                                  className="rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-emerald-400 disabled:opacity-50"
                                >
                                  {ev.alreadyLogged || loggedEventIds[ev.id]
                                    ? "Logged"
                                    : "+ Log Worklog"}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
            {/* COMPACT SHIFT STRIP (Countdown lives in sticky top bar) */}
            {(() => {
              const checkIn = data.todayEntry?.checkIn || "";
              const checkOut = data.todayEntry?.checkOut || "";
              const officeHours = data.settings.officeHoursLimit ?? 9;
              const limitMs = Math.max(1, officeHours) * 3600 * 1000;
              const nowHm = () => {
                const d = new Date();
                return `${String(d.getHours()).padStart(2, "0")}:${String(
                  d.getMinutes()
                ).padStart(2, "0")}`;
              };
              const parseTodayHmMs = (hm: string) => {
                if (!/^\d{2}:\d{2}$/.test(hm)) return null;
                const [hh, mm] = hm.split(":").map(Number);
                const d = new Date();
                d.setHours(hh, mm, 0, 0);
                return d.getTime();
              };
              const inMs = parseTodayHmMs(checkIn);
              const targetOutMs = inMs !== null ? inMs + limitMs : null;
              const targetStr = targetOutMs
                ? new Date(targetOutMs).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "—";

              return (
                <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3.5 py-2.5 shadow-sm">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Today&apos;s Shift ({officeHours}h)
                    </span>
                    {!checkIn ? (
                      <button
                        type="button"
                        onClick={() => saveTodayShift({ checkIn: nowHm() })}
                        className="rounded-md bg-sky-500 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-sky-400"
                      >
                        Check In ({nowHm()})
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          saveTodayShift({ checkIn: "", checkOut: "" })
                        }
                        className="text-[10px] text-[var(--text-muted)] hover:text-rose-500"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  {checkIn && (
                    <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                      <label className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1">
                        <span className="block text-[9px] text-[var(--text-muted)]">
                          Check In
                        </span>
                        <input
                          type="time"
                          value={checkIn}
                          onChange={(e) =>
                            void saveTodayShift({ checkIn: e.target.value })
                          }
                          className="w-full bg-transparent font-semibold text-[var(--text-primary)] outline-none"
                        />
                      </label>
                      {checkOut ? (
                        <label className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1">
                          <span className="block text-[9px] text-[var(--text-muted)]">
                            Check Out
                          </span>
                          <input
                            type="time"
                            value={checkOut}
                            onChange={(e) =>
                              void saveTodayShift({ checkOut: e.target.value })
                            }
                            className="w-full bg-transparent font-semibold text-emerald-500 outline-none"
                          />
                        </label>
                      ) : (
                        <div className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1">
                          <span className="block text-[9px] text-[var(--text-muted)]">
                            Target Out
                          </span>
                          <span className="font-semibold text-sky-500">
                            {targetStr}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-main)] pt-2 text-[11px]">
                    {data.settings.portalUrl ? (
                      <button
                        type="button"
                        onClick={() => {
                          const w = 1120;
                          const h = 780;
                          const left = Math.max(0, Math.round((window.screen.width - w) / 2));
                          const top = Math.max(0, Math.round((window.screen.height - h) / 2));
                          window.open(
                            data.settings.portalUrl,
                            "hrPortalPopup",
                            `width=${w},height=${h},left=${left},top=${top},location=yes,resizable=yes,scrollbars=yes`
                          );
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-400 transition hover:bg-sky-500/20"
                      >
                        <span>
                          Open {data.settings.portalName?.trim() || "HR Portal"} ↗
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsTab("integrations");
                          setShowSettingsModal(true);
                        }}
                        className="text-[11px] text-[var(--text-muted)] hover:text-sky-400"
                      >
                        + Add HR Portal shortcut (Spine, Keka, etc.)
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                Leave Balance (Today)
                </div>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="text-3xl font-semibold text-[var(--text-primary)]">
                    {data.todayEntry?.balance ?? 0}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">days</span>
                </div>
                <div className="mt-2 text-xs text-[var(--text-muted)]">
                  +{data.settings.monthlyLeaveCredit} credited at month-end
                </div>
                {data.settings.annualCycleStartMonth > 0 &&
                  (data.todayEntry?.balance ?? 0) >
                    (data.settings.maxLeaveCarryForward ?? 24) && (
                    <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-500">
                      {Number(
                        (
                          (data.todayEntry?.balance ?? 0) -
                          (data.settings.maxLeaveCarryForward ?? 24)
                        ).toFixed(2)
                      )}{" "}
                      leave(s) exceed the{" "}
                      {data.settings.maxLeaveCarryForward ?? 24} carry-forward
                      cap and will lapse at year-end.
                    </div>
                  )}
              </div>

              {(() => {
                const todayIn = data.todayEntry?.checkIn || "";
                const todayOut = data.todayEntry?.checkOut || "";
                const workedHrs =
                  computeWorkedHours(todayIn, todayOut) ??
                  (() => {
                    const inMin = parseTimeToMinutes(todayIn);
                    if (inMin === null || todayOut) return null;
                    const now = new Date(shiftNowMs);
                    const nowMin = now.getHours() * 60 + now.getMinutes();
                    return Number(
                      (Math.max(0, nowMin - inMin) / 60).toFixed(2)
                    );
                  })();
                const loggedHrs = Number((gcalLoggedMinutes / 60).toFixed(2));
                if (workedHrs === null && loggedHrs === 0) return null;
                const targetHrs = workedHrs ?? 8;
                const pct =
                  targetHrs > 0
                    ? Math.min(100, Math.round((loggedHrs / targetHrs) * 100))
                    : 0;
                const remaining =
                  workedHrs !== null
                    ? Number(Math.max(0, workedHrs - loggedHrs).toFixed(2))
                    : null;
                return (
                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                      <span>Daily Wrap-Up</span>
                      <span className="text-[11px] font-medium text-sky-400">
                        {pct}% logged
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>
                        Worked:{" "}
                        <strong className="text-[var(--text-primary)]">
                          {workedHrs !== null ? `${workedHrs}h` : "—"}
                        </strong>
                      </span>
                      <span>
                        Logged:{" "}
                        <strong className="text-emerald-400">
                          {loggedHrs}h
                        </strong>
                      </span>
                    </div>
                    {remaining !== null && remaining > 0.1 && (
                      <p className="mt-1 text-[10px] text-amber-400">
                        {remaining}h unlogged vs attendance
                      </p>
                    )}
                  </div>
                );
              })()}

              {(() => {
                const credits = data.compOffCredits ?? [];
                if (credits.length === 0) return null;
                const available = credits.filter(
                  (c) => c.status === "available"
                );
                const usedCount = credits.filter(
                  (c) => c.status === "used"
                ).length;
                const lapsedCount = credits.filter(
                  (c) => c.status === "lapsed"
                ).length;
                const expiringSoon = available.filter(
                  (c) => diffDays(data.today, c.expiresDate) <= 10
                );
                return (
                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                      <span>Comp Off+ Credits</span>
                      <span className="rounded-full bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-400">
                        {available.length} avail
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                      <span>Used: {usedCount}</span>
                      <span>Lapsed: {lapsedCount}</span>
                    </div>
                    {expiringSoon.length > 0 && (
                      <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-500">
                        {expiringSoon.length} CO+ expiring soon (next:{" "}
                        {formatDayMonth(expiringSoon[0].expiresDate)})
                      </div>
                    )}
                    {available.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {available.map((c) => {
                          const daysLeft = diffDays(data.today, c.expiresDate);
                          return (
                            <div
                              key={c.earnedDate}
                              className="flex items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px]"
                            >
                              <span className="font-medium text-[var(--text-primary)]">
                                {formatDayMonth(c.earnedDate)}
                              </span>
                              <span
                                className={
                                  daysLeft <= 10
                                    ? "text-amber-400"
                                    : "text-[var(--text-muted)]"
                                }
                              >
                                exp {formatDayMonth(c.expiresDate)} ({daysLeft}d)
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-muted)]">
                  <span className="truncate">
                    WFO Rate ({formatMonthLabel(selectedMonth)})
                  </span>
                  <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                    Target {data.settings.wfoTargetPercent}%
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-4">
                  <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
                    <svg className="h-16 w-16 -rotate-90" viewBox="0 0 36 36">
                      <circle
                        cx="18"
                        cy="18"
                        r="15.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        className="text-[var(--bg-subtle)]"
                      />
                      <circle
                        cx="18"
                        cy="18"
                        r="15.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={`${Math.min(
                          100,
                          activePeriodSummary?.wfoRate ?? 0
                        )}, 100`}
                        className={
                          (activePeriodSummary?.wfoRate ?? 0) >=
                          data.settings.wfoTargetPercent
                            ? "text-sky-500"
                            : "text-amber-500"
                        }
                      />
                    </svg>
                    <span className="absolute text-xs font-bold tabular-nums text-[var(--text-primary)]">
                      {activePeriodSummary?.wfoRate ?? 0}%
                    </span>
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    <div className="font-semibold text-[var(--text-primary)]">
                      {activePeriodSummary?.WFO ?? 0} WFO ·{" "}
                      {activePeriodSummary?.WFH ?? 0} WFH
                    </div>
                    <div className="mt-0.5">
                      {(activePeriodSummary?.wfoRate ?? 0) >=
                      data.settings.wfoTargetPercent
                        ? "On track for hybrid target"
                        : "Below target WFO %"}
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                <div className="text-xs font-medium text-[var(--text-muted)]">
                  Cycle Quotas ({formatMonthLabel(selectedMonth)})
                </div>
                <div className="mt-3 space-y-2.5 text-xs">
                  {[
                    {
                      label: "WFH",
                      used: activePeriodSummary?.WFH ?? 0,
                      max: data.settings.allowedWfhPerCycle,
                      barClass: "bg-emerald-500",
                    },
                    {
                      label: "Leaves",
                      used:
                        (data.settings.includeCompOffInLeaveQuota ?? true)
                          ? (activePeriodSummary?.leaveUsedTotal ?? 0)
                          : Number(
                              Math.max(
                                0,
                                (activePeriodSummary?.leaveUsedTotal ?? 0) -
                                  (activePeriodSummary?.["CO-"] ?? 0)
                              ).toFixed(2)
                            ),
                      max: data.settings.allowedLeavesPerCycle,
                      barClass: "bg-sky-500",
                    },
                    {
                      label: "Early Checkout",
                      used: activePeriodSummary?.earlyCheckout ?? 0,
                      max: data.settings.allowedEarlyCheckoutPerCycle,
                      barClass: "bg-amber-500",
                    },
                    {
                      label: "Late Check-In",
                      used: activePeriodSummary?.lateCheckin ?? 0,
                      max: data.settings.allowedLateCheckinPerCycle,
                      barClass: "bg-pink-500",
                    },
                  ].map((q) => {
                    const pct =
                      q.max > 0 ? Math.min(100, (q.used / q.max) * 100) : 0;
                    const over = q.used > q.max;
                    return (
                      <div key={q.label}>
                        <div className="mb-1 flex items-center justify-between">
                          <span className="text-[var(--text-secondary)]">
                            {q.label}
                          </span>
                          <span
                            className={`font-semibold tabular-nums ${
                              over
                                ? "text-rose-500"
                                : "text-[var(--text-primary)]"
                            }`}
                          >
                            {q.used} / {q.max}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                          <div
                            className={`h-full rounded-full transition-all ${
                              over ? "bg-rose-500" : q.barClass
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
                <div className="text-xs font-medium text-[var(--text-muted)]">
                  Current Sprint ({currentSprintSummary?.label ?? "—"})
                </div>
                <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-lg bg-[var(--bg-subtle)] p-1.5">
                    <div className="text-xs font-semibold text-sky-500">
                      {currentSprintSummary?.WFO ?? 0}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      WFO
                    </div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-subtle)] p-1.5">
                    <div className="text-xs font-semibold text-emerald-500">
                      {currentSprintSummary?.WFH ?? 0}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      WFH
                    </div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-subtle)] p-1.5">
                    <div className="text-xs font-semibold text-rose-500">
                      {currentSprintSummary?.leaveUsedTotal ?? 0}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      Leave
                    </div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-subtle)] p-1.5">
                    <div className="text-xs font-semibold text-[var(--text-secondary)]">
                      {currentSprintSummary?.WO ?? 0}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      WO
                    </div>
                  </div>
                </div>
              </div>

              {(() => {
                const curBal = data.todayEntry?.balance ?? 0;
                const curWfo = activePeriodSummary?.WFO ?? 0;
                const curWfh = activePeriodSummary?.WFH ?? 0;
                const projBal = Number((curBal - simLeaves).toFixed(2));
                const projPool = curWfo + simWfo + curWfh + simWfh;
                const projWfoPct =
                  projPool > 0
                    ? Math.round(((curWfo + simWfo) / projPool) * 100)
                    : 0;
                return (
                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                    <button
                      type="button"
                      onClick={() => setSimOpen((v) => !v)}
                      className="flex w-full items-center justify-between text-xs font-semibold text-[var(--text-primary)] hover:text-sky-500"
                    >
                      <span>Leave &amp; WFO% Simulator</span>
                      {simOpen ? (
                        <ChevronUp className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      )}
                    </button>
                    {simOpen && (
                      <div className="mt-3 space-y-2.5">
                        <div className="grid grid-cols-3 gap-2">
                          <label className="text-[10px] text-[var(--text-muted)]">
                            +Leaves
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              value={simLeaves}
                              onChange={(e) =>
                                setSimLeaves(Math.max(0, Number(e.target.value)))
                              }
                              className="mt-0.5 w-full rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1.5 py-1 text-xs text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="text-[10px] text-[var(--text-muted)]">
                            +WFH
                            <input
                              type="number"
                              min="0"
                              value={simWfh}
                              onChange={(e) =>
                                setSimWfh(Math.max(0, Number(e.target.value)))
                              }
                              className="mt-0.5 w-full rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1.5 py-1 text-xs text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="text-[10px] text-[var(--text-muted)]">
                            +WFO
                            <input
                              type="number"
                              min="0"
                              value={simWfo}
                              onChange={(e) =>
                                setSimWfo(Math.max(0, Number(e.target.value)))
                              }
                              className="mt-0.5 w-full rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-1.5 py-1 text-xs text-[var(--text-primary)]"
                            />
                          </label>
                        </div>
                        <div className="flex items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px]">
                          <span className="text-[var(--text-muted)]">
                            Projected Bal:{" "}
                            <strong
                              className={
                                projBal < 0
                                  ? "text-rose-500"
                                  : "text-[var(--text-primary)]"
                              }
                            >
                              {projBal}
                            </strong>
                          </span>
                          <span className="text-[var(--text-muted)]">
                            WFO:{" "}
                            <strong
                              className={
                                projWfoPct >= data.settings.wfoTargetPercent
                                  ? "text-emerald-500"
                                  : "text-amber-500"
                              }
                            >
                              {projWfoPct}%
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
          </div>
          )}

          {/* Live Visible Cycles Breakdown (Synced with Slider) */}
          {rightPanelTab === "cycles" && visibleCyclesBreakdown.length > 0 && (
                <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Visible Cycles
                  </div>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    Synced with the months currently on screen.
                  </p>
                  <div className="mt-3 space-y-2.5">
                    {visibleCyclesBreakdown.map(
                      ({ cycleKey, summary, endBalance }) => (
                        <div
                          key={cycleKey}
                          className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-2.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between font-semibold text-[var(--text-primary)]">
                            <span>Cycle · {formatMonthLabel(cycleKey)}</span>
                            <span
                              className={
                                endBalance >= 0
                                  ? "text-emerald-500"
                                  : "text-rose-500"
                              }
                            >
                              Bal {endBalance}
                            </span>
                          </div>
                          <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
                            <span>
                              WFO:{" "}
                              <strong className="text-sky-500">
                                {summary.WFO} ({summary.wfoRate}%)
                              </strong>
                            </span>
                            <span>
                              WFH:{" "}
                              <strong
                                className={
                                  summary.WFH > data.settings.allowedWfhPerCycle
                                    ? "text-rose-500"
                                    : "text-emerald-500"
                                }
                              >
                                {summary.WFH}/{data.settings.allowedWfhPerCycle}
                              </strong>
                            </span>
                            <span>
                              Leave:{" "}
                              <strong className="text-rose-500">
                                {summary.Leave} (
                                {(data.settings.includeCompOffInLeaveQuota ??
                                true)
                                  ? summary.leaveUsedTotal
                                  : Number(
                                      Math.max(
                                        0,
                                        summary.leaveUsedTotal - summary["CO-"]
                                      ).toFixed(2)
                                    )}
                                /{data.settings.allowedLeavesPerCycle})
                              </strong>
                            </span>
                            <span>
                              HD:{" "}
                              <strong className="text-amber-500">
                                {summary.HD}
                              </strong>
                            </span>
                            <span>
                              CO+:{" "}
                              <strong className="text-teal-500">
                                {summary["CO+"]}
                              </strong>
                            </span>
                            <span>
                              CO-:{" "}
                              <strong className="text-orange-500">
                                {summary["CO-"]}
                              </strong>
                            </span>
                            <span>
                              Holiday:{" "}
                              <strong className="text-purple-500">
                                {summary.Holiday}
                              </strong>
                            </span>
                            <span>
                              WO:{" "}
                              <strong className="text-[var(--text-secondary)]">
                                {summary.WO}
                              </strong>
                            </span>
                            <span className="col-span-2">
                              EC/LC:{" "}
                              <strong className="text-amber-500">
                                {summary.earlyCheckout}/
                                {data.settings.allowedEarlyCheckoutPerCycle} ·{" "}
                                {summary.lateCheckin}/
                                {data.settings.allowedLateCheckinPerCycle}
                              </strong>
                            </span>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}
        </aside>
        )}
      </div>
      </div>

      {/* BULK MODAL */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={saveBulkRange}
            className="w-full max-w-md rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                Bulk Range Update
              </h3>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={bulkStart}
                    onChange={(e) => setBulkStart(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={bulkEnd}
                    onChange={(e) => setBulkEnd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Status
                </label>
                <select
                  value={bulkStatus}
                  onChange={(e) =>
                    setBulkStatus(e.target.value as CalendarStatus)
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st} — {STATUS_STYLES[st].label}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={bulkSkipWeekends}
                  onChange={(e) => setBulkSkipWeekends(e.target.checked)}
                />
                Skip Saturdays & Sundays (keep them as WO)
              </label>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={bulkNote}
                  onChange={(e) => setBulkNote(e.target.value)}
                  placeholder="e.g. Annual Vacation"
                  className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingDate === "bulk"}
                className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
              >
                Apply Range
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT PAYMENT CYCLE MODAL */}
      {showCycleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                Edit Payment Cycle ({formatMonthLabel(selectedMonth)})
              </h3>
              <button
                type="button"
                onClick={() => setShowCycleModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Customize the start and end dates for this month&apos;s payment
              cycle. Overlapping dates with adjacent cycles will trigger an
              alert.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Cycle Start Date
                </label>
                <input
                  type="date"
                  value={cycleStartDraft}
                  onChange={(e) =>
                    checkCycleOverlapsLive(e.target.value, cycleEndDraft)
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Cycle End Date
                </label>
                <input
                  type="date"
                  value={cycleEndDraft}
                  onChange={(e) =>
                    checkCycleOverlapsLive(cycleStartDraft, e.target.value)
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            {cycleError && (
              <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {cycleError}
              </div>
            )}

            {cyclePreviewOverlaps.length > 0 && (
              <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Overlap Alert
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {cyclePreviewOverlaps.map((o) => (
                    <li key={o.adjacentCycleKey}>{o.message}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              {data.activeCycleOverridden ? (
                <button
                  type="button"
                  onClick={resetCycleOverride}
                  disabled={savingDate === "cycle"}
                  className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  Reset Default
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCycleModal(false)}
                  className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                {cyclePreviewOverlaps.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => saveCycleOverride(true)}
                    disabled={savingDate === "cycle"}
                    className="rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
                  >
                    Save Anyway
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => saveCycleOverride(false)}
                    disabled={savingDate === "cycle"}
                    className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
                  >
                    Save Cycle
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* COMMAND PALETTE (⌘K) */}
      {cmdOpen && (() => {
        const actions = [
          {
            id: "tab-grid",
            label: "Go to Calendar",
            hint: "Attendance & Leave",
            run: () => setActiveTab("grid"),
          },
          {
            id: "tab-summaries",
            label: "Go to Summaries",
            hint: "Annual, Cycle, Monthly & Sprint",
            run: () => setActiveTab("summaries"),
          },
          {
            id: "tab-daily",
            label: "Go to Daily Worklog",
            hint: "Tasks & Timers",
            run: () => setActiveTab("daily"),
          },
          {
            id: "tab-worklog",
            label: "Go to Worklog & Insights",
            hint: "Entries, Tickets & Jira Sync",
            run: () => setActiveTab("worklog"),
          },
          {
            id: "tab-jira",
            label: "Go to Jira Workspace",
            hint: "Tickets, Timesheet & Sprint Rollover",
            run: () => setActiveTab("jira"),
          },
          {
            id: "view-toggle",
            label:
              calendarView === "grid"
                ? "Switch to Attendance Sheet (Rows)"
                : "Switch to Calendar Grid",
            hint: "View Mode",
            run: () => {
              setActiveTab("grid");
              setCalendarView(calendarView === "grid" ? "rows" : "grid");
            },
          },
          {
            id: "print-report",
            label: "Open Printable Cycle Report (PDF)",
            hint: "Report",
            run: () => setShowPrintReport(true),
          },
          {
            id: "open-scratchpad",
            label: "Open Scratchpad / Quick Notes",
            hint: "Pinned & Daily Notes",
            run: () => setShowScratchpad(true),
          },
          {
            id: "open-activity",
            label: "Open Recent Activity & Sync Log",
            hint: "Attendance, Jira, Google, Imports",
            run: () => setShowActivity(true),
          },
          {
            id: "open-team",
            label: "Open Team Availability & Approvals",
            hint: "Who's In Today & Leave Requests",
            run: () => setShowTeamModal(true),
          },
          {
            id: "open-hub",
            label: "Open Smart Hub (Suggestions, Bundles, Forecasting, Handbook)",
            hint: "Smart Helpers",
            run: () => setShowHubModal(true),
          },
          ...(/^(log|mark)\s+/i.test(cmdQuery.trim())
            ? [
                {
                  id: "nl-quick-cmd",
                  label: `Run Quick Command: "${cmdQuery.trim()}"`,
                  hint: "Natural Language Entry",
                  run: async () => {
                    const res = await fetch("/api/productivity", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        mode: "nl_command",
                        text: cmdQuery.trim(),
                      }),
                    });
                    const j = await res.json();
                    setBannerMsg(j.message || j.error || "Executed");
                    await fetchCalendar();
                    setWorklogRefreshKey((k) => k + 1);
                  },
                },
              ]
            : []),
          ...(access?.permissions["admin.access"]
            ? [
                {
                  id: "open-admin",
                  label: "Open Admin Dashboard",
                  hint: "Orgs, Depts, Roles & Action Permissions",
                  run: () => setShowAdminModal(true),
                },
              ]
            : []),
          {
            id: "open-settings",
            label: "Open Settings",
            hint: "Theme, Rules, Backup & Google Calendar",
            run: () => setShowSettingsModal(true),
          },
          {
            id: "open-backup",
            label: "Open Backup & Data Management",
            hint: "Export, Import & Clear Data",
            run: () => {
              setSettingsTab("backup");
              setShowSettingsModal(true);
            },
          },
        ].filter(
          (a) =>
            !cmdQuery.trim() ||
            a.label.toLowerCase().includes(cmdQuery.toLowerCase()) ||
            a.hint.toLowerCase().includes(cmdQuery.toLowerCase())
        );

        return (
          <div
            className="no-print fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-20"
            onClick={() => setCmdOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl"
            >
              <div className="flex items-center gap-2 border-b border-[var(--border-main)] px-3.5 py-2.5">
                <Command className="h-4 w-4 text-sky-500" />
                <input
                  autoFocus
                  type="text"
                  value={cmdQuery}
                  onChange={(e) => setCmdQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && actions[0]) {
                      actions[0].run();
                      setCmdOpen(false);
                    }
                  }}
                  placeholder="Type a command or jump to a section..."
                  className="w-full bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
                />
                <button
                  type="button"
                  onClick={() => setCmdOpen(false)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto p-1.5">
                {actions.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                    No matching commands.
                  </p>
                ) : (
                  actions.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        a.run();
                        setCmdOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition hover:bg-[var(--bg-hover)]"
                    >
                      <span className="font-medium text-[var(--text-primary)]">
                        {a.label}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {a.hint}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* PRINTABLE CYCLE REPORT MODAL */}
      {showPrintReport && (() => {
        const periodDays = data.days.filter(
          (d) =>
            d.date >= data.activeRange.startDate &&
            d.date <= data.activeRange.endDate
        );
        const periodSum = summarizeDays(
          formatMonthLabel(selectedMonth),
          periodDays
        );
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div className="print-only-area max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-6 shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-main)] pb-4">
                <div>
                  <h2 className="text-lg font-bold text-[var(--text-primary)]">
                    Attendance Report — {formatMonthLabel(selectedMonth)}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {formatShortDate(data.activeRange.startDate)} –{" "}
                    {formatShortDate(data.activeRange.endDate)} ·{" "}
                    {authUser?.name || authUser?.email}
                  </p>
                </div>
                <div className="no-print flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print / Save PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPrintReport(false)}
                    className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  >
                    Close
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[var(--border-main)] p-3">
                  <div className="text-[11px] text-[var(--text-muted)]">WFO Rate</div>
                  <div className="mt-1 text-lg font-bold text-sky-500">
                    {periodSum.wfoRate}% ({periodSum.WFO} WFO / {periodSum.WFH} WFH)
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-main)] p-3">
                  <div className="text-[11px] text-[var(--text-muted)]">Leaves Taken</div>
                  <div className="mt-1 text-lg font-bold text-rose-500">
                    {periodSum.leaveUsedTotal} (CO-: {periodSum["CO-"]})
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-main)] p-3">
                  <div className="text-[11px] text-[var(--text-muted)]">EC / LC Flags</div>
                  <div className="mt-1 text-lg font-bold text-amber-500">
                    {periodSum.earlyCheckout} EC · {periodSum.lateCheckin} LC
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-main)] p-3">
                  <div className="text-[11px] text-[var(--text-muted)]">Closing Balance</div>
                  <div className="mt-1 text-lg font-bold text-[var(--text-primary)]">
                    {periodDays[periodDays.length - 1]?.balance ?? 0} days
                  </div>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border-main)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Day</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">In – Out</th>
                      <th className="px-3 py-2">Flags</th>
                      <th className="px-3 py-2 text-right">Bal</th>
                      <th className="px-3 py-2">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)]">
                    {periodDays.map((d) => (
                      <tr key={d.date}>
                        <td className="px-3 py-1.5 tabular-nums">{formatShortDate(d.date)}</td>
                        <td className="px-3 py-1.5 text-[var(--text-muted)]">{d.dayName.slice(0, 3)}</td>
                        <td className="px-3 py-1.5 font-semibold">{d.status}</td>
                        <td className="px-3 py-1.5 tabular-nums text-[var(--text-muted)]">
                          {d.checkIn || d.checkOut
                            ? `${d.checkIn || "--:--"}–${d.checkOut || "--:--"}`
                            : "—"}
                        </td>
                        <td className="px-3 py-1.5 text-[11px]">
                          {[d.earlyCheckout ? "EC" : "", d.lateCheckin ? "LC" : ""]
                            .filter(Boolean)
                            .join(", ") || "—"}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{d.balance}</td>
                        <td className="px-3 py-1.5 text-[var(--text-muted)]">{d.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SETTINGS MODAL */}
      {showSettingsModal && settingsForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={saveSettings}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                Calendar &amp; Payment Cycle Settings
              </h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex gap-1 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1 text-xs">
              {[
                { id: "general", label: "General & Theme" },
                { id: "rules", label: "Rules & Limits" },
                { id: "integrations", label: "Google Calendar" },
                { id: "backup", label: "Backup" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() =>
                    setSettingsTab(
                      tab.id as "general" | "rules" | "integrations" | "backup"
                    )
                  }
                  className={`flex-1 rounded-lg px-2.5 py-1.5 font-medium transition ${
                    settingsTab === tab.id
                      ? "bg-[var(--bg-card)] text-sky-500 shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="mt-4 space-y-3">
              {settingsTab === "general" && (
              <>
              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Building2 className="h-3.5 w-3.5 text-indigo-400" />
                    Organization &amp; Department
                  </div>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    Current: {access?.orgName ?? "Personal Mode"}
                    {access?.deptName ? ` · ${access.deptName}` : ""}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <select
                    value={pendingOrgId}
                    onChange={(e) => {
                      setPendingOrgId(e.target.value);
                      setPendingDeptId("");
                    }}
                    className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Personal Mode (None)</option>
                    {orgOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={pendingDeptId}
                    disabled={!pendingOrgId}
                    onChange={(e) => setPendingDeptId(e.target.value)}
                    className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs disabled:opacity-50"
                  >
                    <option value="">No Specific Department</option>
                    {deptOptions
                      .filter((d) => d.orgId === pendingOrgId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowOrgCompare(true)}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    Compare &amp; Apply
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  <Palette className="h-3.5 w-3.5 text-sky-500" />
                  App Theme
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {THEME_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setSettingsForm({ ...settingsForm, theme: t.id })
                      }
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                        (settingsForm.theme ?? "light") === t.id
                          ? "border-sky-500 bg-sky-500/15 text-sky-500"
                          : "border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-400/50"
                        style={{ backgroundColor: t.swatch }}
                      />
                      <span className="truncate">{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Payment Cycle Start Day
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={settingsForm.paymentCycleStartDay}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        paymentCycleStartDay: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Default Weekday Status
                  </label>
                  <select
                    value={settingsForm.defaultWeekdayStatus}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        defaultWeekdayStatus: e.target.value as CalendarStatus,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  >
                    <option value="WFO">WFO</option>
                    <option value="WFH">WFH</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Monthly Leave Credit
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={settingsForm.monthlyLeaveCredit}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        monthlyLeaveCredit: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Opening Balance
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    value={settingsForm.openingBalance}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        openingBalance: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Office Shift Limit (Hours)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="24"
                    value={settingsForm.officeHoursLimit ?? 9}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        officeHoursLimit: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    WFO Target (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={settingsForm.wfoTargetPercent}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        wfoTargetPercent: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>
              </>
              )}

              {settingsTab === "rules" && (
              <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Allowed WFH / Cycle
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={settingsForm.allowedWfhPerCycle}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        allowedWfhPerCycle: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Comp Off+ Validity (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={settingsForm.compOffValidityDays ?? 29}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        compOffValidityDays: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Allowed EC / Cycle
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={settingsForm.allowedEarlyCheckoutPerCycle}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        allowedEarlyCheckoutPerCycle: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Allowed LC / Cycle
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={settingsForm.allowedLateCheckinPerCycle}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        allowedLateCheckinPerCycle: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Allowed Leaves / Cycle
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={settingsForm.allowedLeavesPerCycle}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        allowedLeavesPerCycle: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={settingsForm.includeCompOffInLeaveQuota ?? true}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      includeCompOffInLeaveQuota: e.target.checked,
                    })
                  }
                  className="h-3.5 w-3.5 rounded border-[var(--border-main)] accent-sky-500"
                />
                <span>
                  Include CO- (Comp Off taken) when comparing against Allowed
                  Leaves / Cycle
                </span>
              </label>

              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3">
                <p className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                  Attendance Auto-Flagging Rules
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Late Check-in Cutoff
                    </label>
                    <input
                      type="time"
                      value={settingsForm.lateCheckinTime ?? "10:30"}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          lateCheckinTime: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Early Checkout Min Hours
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="24"
                      value={settingsForm.earlyCheckoutMinHours ?? 7}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          earlyCheckoutMinHours: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                </div>
                <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={
                      settingsForm.earlyCheckoutPrecedesLateCheckin ?? true
                    }
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        earlyCheckoutPrecedesLateCheckin: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-[var(--border-main)] accent-sky-500"
                  />
                  <span>
                    Early Checkout precedes Late Check-in (skip LC if EC applies)
                  </span>
                </label>
              </div>

              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3">
                <p className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                  Annual Attendance &amp; Carry-Forward Cycle
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Annual Cycle Start Month
                    </label>
                    <select
                      value={settingsForm.annualCycleStartMonth ?? 1}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          annualCycleStartMonth: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value={0}>Rolling (No Cap)</option>
                      {[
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
                      ].map((mName, idx) => (
                        <option key={mName} value={idx + 1}>
                          {mName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Max Carry-Forward Leaves
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="365"
                      value={settingsForm.maxLeaveCarryForward ?? 24}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          maxLeaveCarryForward: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                </div>
                <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={settingsForm.annualCycleUsePayoutCycle ?? true}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        annualCycleUsePayoutCycle: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-[var(--border-main)] accent-sky-500"
                  />
                  <span>
                    Align annual cycle with Payout Cycle (e.g., Jan–Dec payout
                    cycles)
                  </span>
                </label>
              </div>
              </>
              )}

              {settingsTab === "integrations" && (
              <>
              <div className="mb-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  HR / Attendance Portal Popup
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Opens your HR portal (Spine HR, Keka, Darwinbox, etc.) in a quick popup window from Today&apos;s Shift.
                </p>
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Portal Name (e.g. Spine HR)"
                    value={settingsForm.portalName ?? ""}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        portalName: e.target.value,
                      })
                    }
                    className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="url"
                    placeholder="Portal URL (https://...)"
                    value={settingsForm.portalUrl ?? ""}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        portalUrl: e.target.value,
                      })
                    }
                    className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Google Calendar Integration
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Syncs attendance as Working Location / OOO (Workspace) or
                      Free status badge (Personal Gmail)
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      gcalStatus?.connected
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-slate-500/15 text-[var(--text-muted)]"
                    }`}
                  >
                    {gcalStatus?.connected ? "Connected" : "Not Connected"}
                  </span>
                </div>

                {gcalStatus?.verified && (
                  <p className="mt-2 text-[11px] text-emerald-400">
                    Connection verified ({gcalStatus.calendarCount ?? 0}{" "}
                    calendars accessible).
                  </p>
                )}
                {gcalStatus?.error && (
                  <p className="mt-2 text-[11px] text-rose-400">
                    {gcalStatus.error}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <a
                    href="/api/google-calendar/connect"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-sky-500"
                  >
                    {gcalStatus?.connected
                      ? "Reconnect Google Calendar"
                      : "Connect Google Calendar"}
                  </a>
                  {gcalStatus?.connected && (
                    <>
                      <button
                        type="button"
                        disabled={gcalBusy}
                        onClick={handleTestGoogleCalendar}
                        className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                      >
                        {gcalBusy ? "Working..." : "Test Connection"}
                      </button>
                      <button
                        type="button"
                        disabled={gcalBusy}
                        onClick={handleSyncActivePeriodToGoogle}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-500 hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        Push Statuses
                      </button>
                      <button
                        type="button"
                        disabled={gcalBusy}
                        onClick={handlePullFromGoogleCalendar}
                        className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-medium text-sky-500 hover:bg-sky-500/25 disabled:opacity-50"
                      >
                        Pull from Google
                      </button>
                      <button
                        type="button"
                        disabled={gcalBusy}
                        onClick={handleDisconnectGoogleCalendar}
                        className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-400 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        Disconnect
                      </button>
                    </>
                  )}
                </div>

                {gcalStatus?.connected && (
                  <div className="mt-3 space-y-2 border-t border-[var(--border-main)] pt-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                        Target Google Calendar
                      </label>
                      <select
                        value={settingsForm.googleCalendarId ?? "primary"}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            googleCalendarId: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      >
                        <option value="primary">Primary Calendar</option>
                        {gcalCalendars
                          .filter((c) => !c.primary)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.summary}
                            </option>
                          ))}
                      </select>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={settingsForm.googleCalendarAutoSync ?? false}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            googleCalendarAutoSync: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-[var(--border-main)] accent-sky-500"
                      />
                      <span>
                        Auto-sync attendance status changes to Google Calendar
                      </span>
                    </label>
                    {gcalSyncMsg && (
                      <p className="text-[11px] text-sky-400">{gcalSyncMsg}</p>
                    )}
                  </div>
                )}
              </div>
              </>
              )}

              {settingsTab === "general" && (
              <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Sprint Anchor Date
                  </label>
                  <input
                    type="date"
                    value={settingsForm.sprintAnchorDate}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        sprintAnchorDate: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Sprint Anchor #
                  </label>
                  <input
                    type="number"
                    value={settingsForm.sprintAnchorNumber}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        sprintAnchorNumber: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="border-t border-[var(--border-main)] pt-3">
                <label className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">
                  Required Worklog Hours by Attendance Type
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {STATUS_OPTIONS.map((st) => (
                    <div key={st}>
                      <span className="block text-[10px] font-medium text-[var(--text-muted)]">
                        {st} (h)
                      </span>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="24"
                        value={
                          (settingsForm.requiredHoursByStatus ??
                            DEFAULT_REQUIRED_HOURS)[st]
                        }
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            requiredHoursByStatus: {
                              ...(settingsForm.requiredHoursByStatus ??
                                DEFAULT_REQUIRED_HOURS),
                              [st]: Number(e.target.value),
                            },
                          })
                        }
                        className="mt-0.5 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-[var(--border-main)] pt-3">
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  <span className="flex items-center gap-2">
                    <Bell className="h-3.5 w-3.5 text-sky-500" />
                    <span>
                      Browser reminders (9h shift target &amp; upcoming meetings)
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={remindersEnabled}
                    onChange={async (e) => {
                      const next = e.target.checked;
                      if (
                        next &&
                        typeof window !== "undefined" &&
                        "Notification" in window &&
                        Notification.permission === "default"
                      ) {
                        await Notification.requestPermission();
                      }
                      setRemindersEnabled(next);
                    }}
                    className="h-3.5 w-3.5 rounded border-[var(--border-main)] accent-sky-500"
                  />
                </label>
              </div>

              </>
              )}

              {settingsTab === "backup" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Backup &amp; Data Management
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Select sections to export, replace via import, or clear.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const allIds = [
                          "dailyWorklogs",
                          "worklogs",
                          "calendar",
                          "recurringTasks",
                          "notes",
                          "settings",
                        ];
                        setBackupSelected((prev) =>
                          prev.length === allIds.length ? [] : allIds
                        );
                        setConfirmDeleteBackup(false);
                      }}
                      className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-sky-500 hover:bg-[var(--bg-hover)]"
                    >
                      {backupSelected.length === 6
                        ? "Deselect All"
                        : "Select All"}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {[
                      {
                        id: "dailyWorklogs",
                        label: "Daily Worklog",
                        desc: "Tasks, statuses, comments & time",
                        count: backupCounts?.dailyWorklogs,
                      },
                      {
                        id: "worklogs",
                        label: "Cumulative Worklog",
                        desc: "Logged entries & Jira sync links",
                        count: backupCounts?.worklogs,
                      },
                      {
                        id: "calendar",
                        label: "Calendar / Attendance",
                        desc: "Day statuses, times & cycle overrides",
                        count:
                          backupCounts !== null
                            ? (backupCounts.calendar ?? 0) +
                              (backupCounts.cycleOverrides ?? 0)
                            : undefined,
                      },
                      {
                        id: "recurringTasks",
                        label: "Recurring Tasks",
                        desc: "Daily recurring task templates",
                        count: backupCounts?.recurringTasks,
                      },
                      {
                        id: "notes",
                        label: "Scratchpad / Notes",
                        desc: "Pinned & daily scratchpad notes",
                        count: backupCounts?.notes,
                      },
                      {
                        id: "settings",
                        label: "Settings",
                        desc: "App, calendar & Jira settings",
                        count: backupCounts?.settings,
                      },
                    ].map((sec) => {
                      const checked = backupSelected.includes(sec.id);
                      return (
                        <label
                          key={sec.id}
                          className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 transition ${
                            checked
                              ? "border-sky-500/40 bg-sky-500/5"
                              : "border-[var(--border-main)] bg-[var(--bg-subtle)]"
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setBackupSelected((prev) =>
                                  prev.includes(sec.id)
                                    ? prev.filter((x) => x !== sec.id)
                                    : [...prev, sec.id]
                                );
                                setConfirmDeleteBackup(false);
                              }}
                              className="h-3.5 w-3.5 rounded border-[var(--border-main)] accent-sky-500"
                            />
                            <div>
                              <div className="text-xs font-medium text-[var(--text-primary)]">
                                {sec.label}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {sec.desc}
                              </div>
                            </div>
                          </div>
                          {sec.count !== undefined && (
                            <span className="rounded-md bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                              {sec.count}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>

                  {backupFeedback && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-xs ${
                        backupFeedback.type === "error"
                          ? "border-rose-500/40 bg-rose-500/10 text-rose-500"
                          : "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                      }`}
                    >
                      {backupFeedback.text}
                    </div>
                  )}

                  {pendingImport && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                      <p className="font-semibold text-amber-500">
                        Confirm Restore &amp; Replace ({pendingImport.fileName})
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                        Restoring will <strong>replace</strong> all existing
                        data in the {backupSelected.length} selected section(s).
                        Unselected sections will not be modified.
                      </p>
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={backupBusy || backupSelected.length === 0}
                          onClick={handleConfirmRestoreBackup}
                          className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-400 disabled:opacity-50"
                        >
                          {backupBusy ? "Restoring..." : "Replace Selected Data"}
                        </button>
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={() => setPendingImport(null)}
                          className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {confirmDeleteBackup && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs">
                      <p className="font-semibold text-rose-500">
                        Confirm Permanent Delete
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                        This will permanently clear all data in the{" "}
                        {backupSelected.length} selected section(s). This cannot
                        be undone.
                      </p>
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={backupBusy || backupSelected.length === 0}
                          onClick={handleDeleteSelectedBackup}
                          className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                        >
                          {backupBusy ? "Clearing..." : "Yes, Delete Selected"}
                        </button>
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={() => setConfirmDeleteBackup(false)}
                          className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-main)] pt-3">
                    <button
                      type="button"
                      disabled={backupBusy || backupSelected.length === 0}
                      onClick={handleExportBackup}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-500 hover:bg-emerald-500/20 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export Selected
                    </button>
                    <button
                      type="button"
                      disabled={backupBusy || backupSelected.length === 0}
                      onClick={() => backupFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-500 hover:bg-sky-500/20 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import &amp; Replace
                    </button>
                    <button
                      type="button"
                      disabled={backupBusy || backupSelected.length === 0}
                      onClick={() => {
                        setPendingImport(null);
                        setConfirmDeleteBackup(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-500 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Selected
                    </button>
                    <input
                      ref={backupFileRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={handleBackupFileSelected}
                      className="hidden"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {settingsTab === "backup" ? (
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="rounded-lg border border-[var(--border-main)] px-4 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Close
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setShowSettingsModal(false)}
                    className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingDate === "settings"}
                    className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
                  >
                    Save Settings
                  </button>
                </>
              )}
            </div>
          </form>
        </div>
      )}

      <ScratchpadDrawer
        open={showScratchpad}
        initialDate={
          data?.todayEntry?.date || new Date().toISOString().slice(0, 10)
        }
        onClose={() => setShowScratchpad(false)}
      />

      <ActivityDrawer
        open={showActivity}
        onClose={() => setShowActivity(false)}
      />

      <AdminDashboardModal
        open={showAdminModal}
        onClose={() => setShowAdminModal(false)}
        onChanged={async () => {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" });
          const meJson = await meRes.json();
          setAccess(meJson.access ?? null);
          await fetchCalendar();
        }}
      />

      <TeamWorkspaceModal
        open={showTeamModal}
        orgName={access?.orgName ?? null}
        onClose={() => setShowTeamModal(false)}
        onCalendarUpdated={async () => {
          await fetchCalendar();
        }}
      />

      <ProductivityHubModal
        open={showHubModal}
        today={data.today}
        onClose={() => setShowHubModal(false)}
        onDataChanged={async () => {
          await fetchCalendar();
          setWorklogRefreshKey((k) => k + 1);
        }}
      />

      <OrgComparisonModal
        open={showOrgCompare}
        orgId={pendingOrgId || null}
        deptId={pendingDeptId || null}
        orgName={
          orgOptions.find((o) => o.id === pendingOrgId)?.name || "Personal Mode"
        }
        deptName={deptOptions.find((d) => d.id === pendingDeptId)?.name}
        onClose={() => setShowOrgCompare(false)}
        onApplied={async () => {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" });
          const meJson = await meRes.json();
          setAccess(meJson.access ?? null);
          await fetchCalendar();
          setShowSettingsModal(false);
        }}
      />

      <footer className="no-print mx-auto mt-8 flex max-w-7xl flex-wrap items-center justify-between gap-2 border-t border-[var(--border-main)] px-4 py-4 text-xs text-[var(--text-muted)]">
        <span>
          &copy; {new Date().getFullYear()} Prateek Bhaskar &ndash; 9867497305
        </span>
        <span className="rounded-md border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
          v{process.env.NEXT_PUBLIC_APP_VERSION || "0.1.0"}
          {process.env.NEXT_PUBLIC_BUILD_SHA
            ? ` (${process.env.NEXT_PUBLIC_BUILD_SHA})`
            : ""}
        </span>
      </footer>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--border-main)] bg-[var(--bg-card)]/95 px-1 py-1.5 backdrop-blur-md lg:hidden"
      >
        {[
          { key: "daily", label: "Daily", icon: CheckSquare },
          { key: "worklog", label: "Worklog", icon: Clock },
          { key: "jira", label: "Jira", icon: Ticket },
          { key: "grid", label: "Calendar", icon: CalendarIcon },
          { key: "summaries", label: "Summary", icon: TrendingUp },
        ].map(({ key, label, icon: Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={`mob-${key}`}
              type="button"
              onClick={() => setActiveTab(key as TabKey)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-medium transition ${
                active
                  ? "text-sky-500"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "scale-110" : ""}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Tools Slide-Over Drawer */}
      {showMobileMenu && (
        <div
          className="no-print fixed inset-0 z-50 flex bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={() => setShowMobileMenu(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-pa-fade-up flex h-full w-72 flex-col justify-between overflow-y-auto border-r border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-2xl"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-sky-500" />
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    Personal Assistant
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobileMenu(false)}
                  className="rounded-lg p-1 text-[var(--text-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <div className="mb-1 px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Navigation
                </div>
                <div className="flex flex-col gap-0.5">
                  {[
                    { key: "daily", label: "Daily Worklog", icon: CheckSquare },
                    { key: "worklog", label: "Worklog", icon: Clock },
                    { key: "jira", label: "Jira", icon: Ticket },
                    { key: "grid", label: "Calendar", icon: CalendarIcon },
                    { key: "summaries", label: "Summaries", icon: TrendingUp },
                  ].map(({ key, label, icon: Icon }) => (
                    <button
                      key={`drawer-${key}`}
                      type="button"
                      onClick={() => {
                        setActiveTab(key as TabKey);
                        setShowMobileMenu(false);
                      }}
                      className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium ${
                        activeTab === key
                          ? "bg-sky-500/15 text-sky-500"
                          : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[var(--border-main)] pt-3">
                <div className="mb-1 px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Team &amp; Tools
                </div>
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowTeamModal(true);
                    }}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Users className="h-4 w-4 text-sky-400" />
                    Team &amp; Approvals
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowHubModal(true);
                    }}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Sparkles className="h-4 w-4 text-amber-400" />
                    Smart Hub
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowScratchpad(true);
                    }}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <StickyNote className="h-4 w-4 text-amber-500" />
                    Notes &amp; Scratchpad
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowActivity(true);
                    }}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <History className="h-4 w-4 text-indigo-400" />
                    Activity Log
                  </button>
                  {access?.permissions["admin.access"] && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileMenu(false);
                        setShowAdminModal(true);
                      }}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-indigo-400 hover:bg-indigo-500/10"
                    >
                      <Shield className="h-4 w-4" />
                      Admin Dashboard
                    </button>
                  )}
                </div>
              </div>

              <div className="border-t border-[var(--border-main)] pt-3">
                <div className="mb-1 px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Actions
                </div>
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setCmdOpen(true);
                      setCmdQuery("");
                    }}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Command className="h-4 w-4 text-sky-400" />
                    Command Palette (⌘K)
                  </button>
                  {access?.permissions["attendance.bulk_edit"] !== false && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileMenu(false);
                        setShowBulkModal(true);
                      }}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Layers className="h-4 w-4 text-purple-500" />
                      Bulk Update Range
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowPrintReport(true);
                    }}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Printer className="h-4 w-4 text-indigo-500" />
                    Print Cycle Report
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowSettingsModal(true);
                    }}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Settings className="h-4 w-4 text-[var(--text-muted)]" />
                    Settings
                  </button>
                </div>
              </div>
            </div>

            {authUser && (
              <div className="mt-4 flex items-center justify-between border-t border-[var(--border-main)] pt-3 text-xs">
                <span className="truncate font-medium text-[var(--text-primary)]">
                  {authUser.name || authUser.email}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-rose-400 hover:bg-rose-500/10"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
