"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Settings,
} from "lucide-react";
import type { CalendarStatus } from "@/lib/calendar";
import type { JiraCachedTicket } from "@/lib/jira";
import { getJiraStatusBadgeClass } from "@/lib/jira-ui";
import JiraTimesheet from "./JiraTimesheet";
import JiraTicketModal from "./JiraTicketModal";
import JiraSprintRollover from "./JiraSprintRollover";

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

function formatShortDate(iso: string): string {
  const datePart = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return iso;
  const [y, m, d] = datePart.split("-").map(Number);
  return `${d} ${SHORT_MONTHS[m - 1] ?? m} ${y}`;
}

function isFinalJiraStatus(status: string): boolean {
  const s = status.trim().toLowerCase();
  if (!s) return false;
  return (
    /\b(done|closed|complete|completed|duplicate|resolved|released|live|prod|deployed|cancel|cancelled|canceled|reject|rejected|wontfix|archived|obsolete)\b/.test(
      s
    ) || /won't\s*fix/.test(s)
  );
}

interface Props {
  today: string;
  calendarStatusByDate: Map<string, CalendarStatus>;
  dayMetaByDate: Map<string, { sprint?: number }>;
  requiredHoursByStatus: Record<string, number>;
}

export default function JiraWorkspace({
  today,
  calendarStatusByDate,
  dayMetaByDate,
  requiredHoursByStatus,
}: Props) {
  const [jiraTab, setJiraTab] = useState<"tickets" | "timesheet" | "sprint">(
    "tickets"
  );
  const [modalTicketKey, setModalTicketKey] = useState<string | null>(null);
  const [configured, setConfigured] = useState(false);
  const [tickets, setTickets] = useState<JiraCachedTicket[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Settings form
  const [showSetup, setShowSetup] = useState(false);
  const [baseUrl, setBaseUrl] = useState("https://liquiloans.atlassian.net");
  const [email, setEmail] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [maskedToken, setMaskedToken] = useState("");
  const [defaultProjectKey, setDefaultProjectKey] = useState("WP");
  const [testingAuth, setTestingAuth] = useState(false);

  // Filters & Pagination
  const [search, setSearch] = useState("");
  const [currentUser, setCurrentUser] = useState("");
  const assigneeInitRef = useRef(false);
  const statusInitRef = useRef(false);
  const [assigneeModes, setAssigneeModes] = useState<
    Record<string, "include" | "exclude">
  >({});
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [showAssigneeMenu, setShowAssigneeMenu] = useState(false);
  const [statusModes, setStatusModes] = useState<
    Record<string, "include" | "exclude">
  >({});
  const [customJql, setCustomJql] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Inline action state
  const [activeAction, setActiveAction] = useState<{
    key: string;
    type: "worklog" | "comment" | "status" | "assignee";
  } | null>(null);
  const [transitions, setTransitions] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [loadingTransitions, setLoadingTransitions] = useState(false);
  const [assignableUsers, setAssignableUsers] = useState<
    Array<{ accountId: string; displayName: string }>
  >([]);
  const [loadingAssignees, setLoadingAssignees] = useState(false);
  const [wlDate, setWlDate] = useState(today);
  const [wlDuration, setWlDuration] = useState("1h");
  const [wlComment, setWlComment] = useState("");
  const [wlAlsoLocal, setWlAlsoLocal] = useState(true);
  const [commentText, setCommentText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadSettings = useCallback(async () => {
    const res = await fetch("/api/jira/settings", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setBaseUrl(json.baseUrl || "https://liquiloans.atlassian.net");
      setEmail(json.email || "");
      setDefaultProjectKey(json.defaultProjectKey || "WP");
      setMaskedToken(json.maskedToken || "");
      setConfigured(Boolean(json.hasToken && json.email));
      if (!json.hasToken || !json.email) {
        setShowSetup(true);
      }
    }
  }, []);

  const loadTickets = useCallback(
    async (sync = false) => {
      if (sync) setSyncing(true);
      try {
        const params = new URLSearchParams();
        if (sync) params.set("sync", "true");
        if (customJql.trim()) params.set("jql", customJql.trim());
        const res = await fetch(`/api/jira/tickets?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          setBanner({ type: "err", text: json.error || "Sync failed" });
          return;
        }
        setConfigured(Boolean(json.configured));
        const loadedTickets: JiraCachedTicket[] = json.tickets ?? [];
        setTickets(loadedTickets);
        if (!statusInitRef.current && loadedTickets.length > 0) {
          statusInitRef.current = true;
          const initialExcluded: Record<string, "include" | "exclude"> = {};
          for (const t of loadedTickets) {
            if (t.status && isFinalJiraStatus(t.status)) {
              initialExcluded[t.status] = "exclude";
            }
          }
          if (Object.keys(initialExcluded).length > 0) {
            setStatusModes(initialExcluded);
          }
        }
        if (json.currentUser) {
          setCurrentUser(json.currentUser);
          if (!assigneeInitRef.current) {
            assigneeInitRef.current = true;
            setAssigneeModes({ [json.currentUser]: "include" });
          }
        }
        if (sync && json.syncedCount !== null) {
          setBanner({
            type: "ok",
            text: `Synced ${json.syncedCount} tickets from Jira.`,
          });
        }
      } finally {
        setSyncing(false);
      }
    },
    [customJql]
  );

  useEffect(() => {
    loadSettings();
    loadTickets(false);
  }, [loadSettings, loadTickets]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestingAuth(true);
    setBanner(null);
    try {
      const res = await fetch("/api/jira/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          email,
          apiToken,
          defaultProjectKey,
          test: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to verify Jira connection",
        });
        return;
      }
      setApiToken("");
      setShowSetup(false);
      setConfigured(true);
      setBanner({
        type: "ok",
        text: `Connected as ${json.user?.displayName || email}.`,
      });
      await loadSettings();
      await loadTickets(true);
    } finally {
      setTestingAuth(false);
    }
  };

  const handleAddToDaily = async (t: JiraCachedTicket) => {
    const res = await fetch("/api/jira/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "add_to_daily",
        ticketKey: t.ticket_key,
        summary: t.summary,
        date: today,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner({ type: "err", text: json.error || "Failed to add task" });
      return;
    }
    setBanner({
      type: "ok",
      text: `Added ${t.ticket_key} to Daily Worklog for ${formatShortDate(today)}.`,
    });
  };

  const handleSubmitWorklog = async (ticketKey: string) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/jira/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "worklog",
          ticketKey,
          date: wlDate,
          duration: wlDuration,
          comment: wlComment,
          alsoLocal: wlAlsoLocal,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "err", text: json.error || "Failed to log time" });
        return;
      }
      setActiveAction(null);
      setWlComment("");
      setBanner({
        type: "ok",
        text: `Logged ${wlDuration} on ${ticketKey} in Jira${
          wlAlsoLocal ? " & local Worklog" : ""
        }.`,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitComment = async (ticketKey: string) => {
    if (!commentText.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/jira/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "comment",
          ticketKey,
          comment: commentText,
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
      setActiveAction(null);
      setCommentText("");
      setBanner({ type: "ok", text: `Posted comment on ${ticketKey}.` });
    } finally {
      setSubmitting(false);
    }
  };

  const openStatusTransition = async (ticketKey: string) => {
    if (
      activeAction?.key === ticketKey &&
      activeAction.type === "status"
    ) {
      setActiveAction(null);
      return;
    }
    setActiveAction({ key: ticketKey, type: "status" });
    setTransitions([]);
    setLoadingTransitions(true);
    try {
      const res = await fetch(
        `/api/jira/tickets?transitionsFor=${encodeURIComponent(ticketKey)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to load transitions",
        });
        setActiveAction(null);
        return;
      }
      setTransitions(json.transitions ?? []);
    } finally {
      setLoadingTransitions(false);
    }
  };

  const handleTransition = async (
    ticketKey: string,
    transition: { id: string; name: string }
  ) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/jira/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "transition",
          ticketKey,
          transitionId: transition.id,
          newStatusName: transition.name,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "err", text: json.error || "Transition failed" });
        return;
      }
      setActiveAction(null);
      setBanner({
        type: "ok",
        text: `Moved ${ticketKey} to ${transition.name}.`,
      });
      await loadTickets(false);
    } finally {
      setSubmitting(false);
    }
  };

  const openAssigneePicker = async (ticketKey: string) => {
    if (
      activeAction?.key === ticketKey &&
      activeAction.type === "assignee"
    ) {
      setActiveAction(null);
      return;
    }
    setActiveAction({ key: ticketKey, type: "assignee" });
    setAssignableUsers([]);
    setLoadingAssignees(true);
    try {
      const res = await fetch(
        `/api/jira/issue?key=${encodeURIComponent(ticketKey)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to load assignable users",
        });
        setActiveAction(null);
        return;
      }
      setAssignableUsers(json.issue?.assignableUsers ?? []);
    } finally {
      setLoadingAssignees(false);
    }
  };

  const handleUpdateAssignee = async (
    ticketKey: string,
    accountId: string | null,
    displayName: string
  ) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/jira/issue", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketKey,
          assigneeAccountId: accountId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "err",
          text: json.error || "Failed to update assignee",
        });
        return;
      }
      setActiveAction(null);
      setBanner({
        type: "ok",
        text: `Assigned ${ticketKey} to ${displayName || "Unassigned"}.`,
      });
      await loadTickets(false);
    } finally {
      setSubmitting(false);
    }
  };

  const statusOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tickets) {
      if (t.status) counts.set(t.status, (counts.get(t.status) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [tickets]);

  const toggleStatusPill = (statusName: string) => {
    setPage(1);
    setStatusModes((prev) => {
      const next = { ...prev };
      const cur = next[statusName];
      if (!cur) next[statusName] = "include";
      else if (cur === "include") next[statusName] = "exclude";
      else delete next[statusName];
      return next;
    });
  };

  const assigneeOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tickets) {
      const key = t.assignee || "Unassigned";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => {
        if (currentUser && a[0] === currentUser) return -1;
        if (currentUser && b[0] === currentUser) return 1;
        return b[1] - a[1] || a[0].localeCompare(b[0]);
      })
      .map(([name, count]) => ({ name, count }));
  }, [tickets, currentUser]);

  const pinnedAssignees = useMemo(() => {
    const top = assigneeOptions.slice(0, 6).map((a) => a.name);
    const set = new Set(top);
    for (const active of Object.keys(assigneeModes)) {
      set.add(active);
    }
    return assigneeOptions.filter((a) => set.has(a.name));
  }, [assigneeOptions, assigneeModes]);

  const searchedAssignees = useMemo(() => {
    const q = assigneeSearch.trim().toLowerCase();
    const pinnedSet = new Set(pinnedAssignees.map((a) => a.name));
    return assigneeOptions.filter((a) => {
      if (q) return a.name.toLowerCase().includes(q);
      return !pinnedSet.has(a.name);
    });
  }, [assigneeOptions, pinnedAssignees, assigneeSearch]);

  const toggleAssigneePill = (name: string) => {
    setPage(1);
    setAssigneeModes((prev) => {
      const next = { ...prev };
      const cur = next[name];
      if (!cur) next[name] = "include";
      else if (cur === "include") next[name] = "exclude";
      else delete next[name];
      return next;
    });
  };

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    const includedStatuses = new Set(
      Object.entries(statusModes)
        .filter(([, mode]) => mode === "include")
        .map(([k]) => k)
    );
    const excludedStatuses = new Set(
      Object.entries(statusModes)
        .filter(([, mode]) => mode === "exclude")
        .map(([k]) => k)
    );
    const includedAssignees = new Set(
      Object.entries(assigneeModes)
        .filter(([, mode]) => mode === "include")
        .map(([k]) => k)
    );
    const excludedAssignees = new Set(
      Object.entries(assigneeModes)
        .filter(([, mode]) => mode === "exclude")
        .map(([k]) => k)
    );
    return tickets.filter((t) => {
      const assigneeLabel = t.assignee || "Unassigned";
      if (
        includedAssignees.size > 0 &&
        !includedAssignees.has(assigneeLabel)
      ) {
        return false;
      }
      if (excludedAssignees.has(assigneeLabel)) return false;
      if (includedStatuses.size > 0 && !includedStatuses.has(t.status)) {
        return false;
      }
      if (excludedStatuses.has(t.status)) return false;
      if (q) {
        const hay = `${t.ticket_key} ${t.summary} ${t.issue_type} ${assigneeLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tickets, search, assigneeModes, statusModes]);

  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedTickets = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTickets.slice(start, start + pageSize);
  }, [filteredTickets, currentPage, pageSize]);

  return (
    <div className="space-y-4">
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

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setJiraTab("tickets")}
              className={`rounded-md px-3 py-1 font-medium ${
                jiraTab === "tickets"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)]"
              }`}
            >
              Tickets ({tickets.length})
            </button>
            <button
              type="button"
              onClick={() => setJiraTab("timesheet")}
              className={`rounded-md px-3 py-1 font-medium ${
                jiraTab === "timesheet"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)]"
              }`}
            >
              Timesheet
            </button>
            <button
              type="button"
              onClick={() => setJiraTab("sprint")}
              className={`rounded-md px-3 py-1 font-medium ${
                jiraTab === "sprint"
                  ? "bg-sky-500/20 text-sky-500"
                  : "text-[var(--text-muted)]"
              }`}
            >
              Sprint Rollover
            </button>
          </div>
          {jiraTab === "tickets" && (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  placeholder="Search key or summary..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="w-56 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-sky-500"
                />
              </div>
              <input
                type="text"
                placeholder="Optional JQL (default: assigned to me)"
                value={customJql}
                onChange={(e) => setCustomJql(e.target.value)}
                className="w-64 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-sky-500"
              />
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!configured || syncing}
            onClick={() => loadTickets(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
            />
            {syncing ? "Syncing..." : "Sync from Jira"}
          </button>
          <button
            type="button"
            onClick={() => setShowSetup((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Settings className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            {configured ? "Jira Settings" : "Connect Jira"}
          </button>
        </div>
      </div>

      {/* Jira Connection Settings Card */}
      {showSetup && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-sm"
        >
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Jira Cloud Connection
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Uses your Atlassian API Token (stored locally in SQLite).{" "}
                <a
                  href="https://id.atlassian.com/manage-profile/security/api-tokens"
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-500 hover:underline"
                >
                  Create API Token ↗
                </a>
              </p>
            </div>
            {configured && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-500">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Configured ({maskedToken})
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Jira Base URL
              </label>
              <input
                type="url"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Atlassian Email
              </label>
              <input
                type="email"
                required
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                API Token {configured ? "(leave blank to keep)" : ""}
              </label>
              <input
                type="password"
                required={!configured}
                placeholder={configured ? maskedToken : "Paste API token"}
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Default Project Key
              </label>
              <input
                type="text"
                value={defaultProjectKey}
                onChange={(e) => setDefaultProjectKey(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            {configured && (
              <button
                type="button"
                onClick={() => setShowSetup(false)}
                className="rounded-lg border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
              >
                Close
              </button>
            )}
            <button
              type="submit"
              disabled={testingAuth}
              className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
            >
              {testingAuth ? "Testing..." : "Save & Test Connection"}
            </button>
          </div>
        </form>
      )}

      {/* Timesheet Tab */}
      {jiraTab === "timesheet" && (
        <JiraTimesheet
          today={today}
          calendarStatusByDate={calendarStatusByDate}
          dayMetaByDate={dayMetaByDate}
          requiredHoursByStatus={requiredHoursByStatus}
          tickets={tickets}
          onSelectTicket={(key) => setModalTicketKey(key)}
        />
      )}

      {/* Sprint Rollover Tab */}
      {jiraTab === "sprint" && (
        <JiraSprintRollover
          today={today}
          currentUser={currentUser}
          calendarStatusByDate={calendarStatusByDate}
          dayMetaByDate={dayMetaByDate}
          onSelectTicket={(key) => setModalTicketKey(key)}
          onTicketsChanged={() => loadTickets(false)}
        />
      )}

      {/* Assignee Include / Exclude Pill Filter + Search */}
      {jiraTab === "tickets" && assigneeOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-2.5 shadow-sm">
          <span className="mr-1 text-[11px] font-medium text-[var(--text-muted)]">
            Assignee:
          </span>
          {pinnedAssignees.map(({ name, count }) => {
            const mode = assigneeModes[name];
            const isMe = Boolean(currentUser && name === currentUser);
            return (
              <button
                key={name}
                type="button"
                onClick={() => toggleAssigneePill(name)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                  mode === "include"
                    ? "border-emerald-500 bg-emerald-500/20 text-emerald-500"
                    : mode === "exclude"
                      ? "border-rose-500 bg-rose-500/15 text-rose-500 line-through"
                      : "border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {mode === "include" && <span>✓</span>}
                {mode === "exclude" && <span>✕</span>}
                <span>{isMe ? `${name} (Me)` : name}</span>
                <span className="opacity-75">({count})</span>
              </button>
            );
          })}

          {/* Search box for other assignees not in pills */}
          <div className="relative">
            <input
              type="text"
              value={assigneeSearch}
              placeholder="Other assignees..."
              onFocus={() => setShowAssigneeMenu(true)}
              onBlur={() => setTimeout(() => setShowAssigneeMenu(false), 150)}
              onChange={(e) => {
                setAssigneeSearch(e.target.value);
                setShowAssigneeMenu(true);
              }}
              className="w-36 rounded-full border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-0.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-sky-500"
            />
            {showAssigneeMenu && searchedAssignees.length > 0 && (
              <div className="absolute left-0 top-full z-30 mt-1 max-h-52 w-56 overflow-auto rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-1 shadow-xl">
                {searchedAssignees.map((a) => {
                  const mode = assigneeModes[a.name];
                  return (
                    <button
                      key={a.name}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        toggleAssigneePill(a.name);
                        setAssigneeSearch("");
                        setShowAssigneeMenu(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <span className="truncate">
                        {mode === "include"
                          ? `✓ ${a.name}`
                          : mode === "exclude"
                            ? `✕ ${a.name}`
                            : a.name}
                      </span>
                      <span className="ml-2 text-[10px] text-[var(--text-muted)]">
                        {a.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {currentUser && (
            <button
              type="button"
              onClick={() => {
                setAssigneeModes({ [currentUser]: "include" });
                setPage(1);
              }}
              className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-500 hover:bg-sky-500/20"
            >
              My Tickets
            </button>
          )}
          {Object.keys(assigneeModes).length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAssigneeModes({});
                setPage(1);
              }}
              className="rounded-full border border-[var(--border-main)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              All
            </button>
          )}
        </div>
      )}

      {/* Status Include / Exclude Pill Filter */}
      {jiraTab === "tickets" && statusOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-2.5 shadow-sm">
          <span className="mr-1 text-[11px] font-medium text-[var(--text-muted)]">
            Status filter (click: Include → Exclude → Clear):
          </span>
          {statusOptions.map(({ name, count }) => {
            const mode = statusModes[name];
            return (
              <button
                key={name}
                type="button"
                onClick={() => toggleStatusPill(name)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                  mode === "include"
                    ? "border-emerald-500 bg-emerald-500/20 text-emerald-500"
                    : mode === "exclude"
                      ? "border-rose-500 bg-rose-500/15 text-rose-500 line-through"
                      : `${getJiraStatusBadgeClass(name)} opacity-75 hover:opacity-100`
                }`}
              >
                {mode === "include" && <span>✓</span>}
                {mode === "exclude" && <span>✕</span>}
                <span>{name}</span>
                <span className="opacity-75">({count})</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              const next: Record<string, "include" | "exclude"> = {};
              for (const opt of statusOptions) {
                if (isFinalJiraStatus(opt.name)) next[opt.name] = "exclude";
              }
              setStatusModes(next);
              setPage(1);
            }}
            className="ml-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-500 hover:bg-sky-500/20"
          >
            Active Only
          </button>
          {Object.keys(statusModes).length > 0 && (
            <button
              type="button"
              onClick={() => {
                setStatusModes({});
                setPage(1);
              }}
              className="ml-1 rounded-full border border-[var(--border-main)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Reset
            </button>
          )}
        </div>
      )}

      {/* Tickets Table */}
      {jiraTab === "tickets" && (
      <div className="overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
      <div className="max-h-[620px] overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 border-b border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)]">
            <tr>
              <th className="px-3 py-2.5">Key</th>
              <th className="px-3 py-2.5">Summary</th>
              <th className="px-3 py-2.5">Type</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Assignee</th>
              <th className="px-3 py-2.5">Priority</th>
              <th className="px-3 py-2.5 text-right">Estimate</th>
              <th className="px-3 py-2.5 text-right">Logged</th>
              <th className="px-3 py-2.5">Start</th>
              <th className="px-3 py-2.5">Due</th>
              <th className="px-3 py-2.5">Updated</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-main)]">
            {paginatedTickets.map((t) => {
              const isActionOpen = activeAction?.key === t.ticket_key;
              return (
                <React.Fragment key={t.ticket_key}>
                  <tr className="hover:bg-[var(--bg-hover)]">
                    <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-sky-500">
                      <button
                        type="button"
                        onClick={() => setModalTicketKey(t.ticket_key)}
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        {t.ticket_key}
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    </td>
                    <td className="min-w-[260px] px-3 py-2.5 font-medium text-[var(--text-primary)]">
                      {t.summary}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[var(--text-secondary)]">
                      {t.issue_type || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => openStatusTransition(t.ticket_key)}
                        title="Click to change Jira status"
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition hover:opacity-80 ${getJiraStatusBadgeClass(
                          t.status
                        )}`}
                      >
                        {t.status || "—"} ▾
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => openAssigneePicker(t.ticket_key)}
                        title="Click to change assignee"
                        className="rounded border border-transparent px-1.5 py-0.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-subtle)] hover:text-sky-500"
                      >
                        {t.assignee || "Unassigned"} ▾
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[var(--text-muted)]">
                      {t.priority || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                      {t.original_estimate || "—"}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${
                        t.original_estimate_seconds > 0 &&
                        t.time_spent_seconds > t.original_estimate_seconds
                          ? "text-rose-500"
                          : t.time_spent_seconds > 0
                            ? "text-sky-500"
                            : "text-[var(--text-muted)]"
                      }`}
                    >
                      <div>{t.time_spent || "—"}</div>
                      {t.original_estimate_seconds > 0 && (() => {
                        const pct = Math.min(
                          100,
                          Math.round(
                            (t.time_spent_seconds / t.original_estimate_seconds) *
                              100
                          )
                        );
                        const over =
                          t.time_spent_seconds > t.original_estimate_seconds;
                        return (
                          <div
                            className="ml-auto mt-1 h-1 w-14 overflow-hidden rounded-full bg-[var(--bg-subtle)]"
                            title={`${Math.round(
                              (t.time_spent_seconds /
                                t.original_estimate_seconds) *
                                100
                            )}% of estimate`}
                          >
                            <div
                              className={`h-full rounded-full ${
                                over
                                  ? "bg-rose-500"
                                  : pct >= 85
                                    ? "bg-amber-500"
                                    : "bg-emerald-500"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        );
                      })()}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-[var(--text-muted)]">
                      {t.start_date ? formatShortDate(t.start_date) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-[var(--text-muted)]">
                      {t.due_date ? formatShortDate(t.due_date) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-[var(--text-muted)]">
                      {formatShortDate(t.updated_at)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleAddToDaily(t)}
                          title="Add to Daily Worklog"
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-500 hover:bg-emerald-500/20"
                        >
                          <Plus className="h-3 w-3" />
                          Daily
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveAction(
                              isActionOpen && activeAction.type === "worklog"
                                ? null
                                : { key: t.ticket_key, type: "worklog" }
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-[10px] font-medium text-sky-500 hover:bg-sky-500/20"
                        >
                          <Clock className="h-3 w-3" />
                          Log Time
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveAction(
                              isActionOpen && activeAction.type === "comment"
                                ? null
                                : { key: t.ticket_key, type: "comment" }
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <MessageSquare className="h-3 w-3" />
                          Comment
                        </button>
                      </div>
                    </td>
                  </tr>
                  {isActionOpen && (
                    <tr className="bg-[var(--bg-subtle)]">
                      <td colSpan={12} className="px-4 py-3">
                        {activeAction.type === "worklog" ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="date"
                              value={wlDate}
                              onChange={(e) => setWlDate(e.target.value)}
                              className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                            />
                            <input
                              type="text"
                              value={wlDuration}
                              onChange={(e) => setWlDuration(e.target.value)}
                              placeholder="30m, 1h"
                              className="w-24 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                            />
                            <input
                              type="text"
                              value={wlComment}
                              onChange={(e) => setWlComment(e.target.value)}
                              placeholder="Worklog comment..."
                              className="w-full flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-primary)] sm:w-auto sm:min-w-[220px]"
                            />
                            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                              <input
                                type="checkbox"
                                checked={wlAlsoLocal}
                                onChange={(e) =>
                                  setWlAlsoLocal(e.target.checked)
                                }
                              />
                              Also log locally
                            </label>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleSubmitWorklog(t.ticket_key)}
                              className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
                            >
                              {submitting ? "Logging..." : "Submit to Jira"}
                            </button>
                          </div>
                        ) : activeAction.type === "comment" ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={commentText}
                              onChange={(e) => setCommentText(e.target.value)}
                              placeholder={`Add comment to ${t.ticket_key}...`}
                              className="w-full flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-primary)] sm:w-auto sm:min-w-[260px]"
                            />
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleSubmitComment(t.ticket_key)}
                              className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
                            >
                              {submitting ? "Posting..." : "Post Comment"}
                            </button>
                          </div>
                        ) : activeAction.type === "assignee" ? (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-medium text-[var(--text-secondary)]">
                              Assign {t.ticket_key} to:
                            </span>
                            {loadingAssignees ? (
                              <span className="text-[var(--text-muted)]">
                                Loading assignable users...
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() =>
                                    handleUpdateAssignee(
                                      t.ticket_key,
                                      null,
                                      "Unassigned"
                                    )
                                  }
                                  className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] hover:text-rose-500 disabled:opacity-50"
                                >
                                  Unassigned
                                </button>
                                {assignableUsers.map((u) => (
                                  <button
                                    key={u.accountId}
                                    type="button"
                                    disabled={submitting}
                                    onClick={() =>
                                      handleUpdateAssignee(
                                        t.ticket_key,
                                        u.accountId,
                                        u.displayName
                                      )
                                    }
                                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${
                                      t.assignee === u.displayName
                                        ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-500"
                                        : "border-sky-500/40 bg-sky-500/15 text-sky-500 hover:bg-sky-500/25"
                                    }`}
                                  >
                                    {u.displayName}
                                  </button>
                                ))}
                              </>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-medium text-[var(--text-secondary)]">
                              Move {t.ticket_key} to:
                            </span>
                            {loadingTransitions ? (
                              <span className="text-[var(--text-muted)]">
                                Loading transitions...
                              </span>
                            ) : transitions.length === 0 ? (
                              <span className="text-[var(--text-muted)]">
                                No transitions available.
                              </span>
                            ) : (
                              transitions.map((tr) => (
                                <button
                                  key={tr.id}
                                  type="button"
                                  disabled={submitting}
                                  onClick={() =>
                                    handleTransition(t.ticket_key, tr)
                                  }
                                  className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-500 hover:bg-sky-500/25 disabled:opacity-50"
                                >
                                  {tr.name}
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {filteredTickets.length === 0 && (
              <tr>
                <td
                  colSpan={12}
                  className="px-4 py-10 text-center text-[var(--text-muted)]"
                >
                  {configured
                    ? "No tickets cached yet. Click 'Sync from Jira' above to pull your tickets."
                    : "Connect your Jira Cloud account above to sync tickets."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-main)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
        <span>
          Showing{" "}
          <strong className="text-[var(--text-primary)]">
            {filteredTickets.length === 0
              ? 0
              : (currentPage - 1) * pageSize + 1}
          </strong>
          –
          <strong className="text-[var(--text-primary)]">
            {Math.min(currentPage * pageSize, filteredTickets.length)}
          </strong>{" "}
          of{" "}
          <strong className="text-[var(--text-primary)]">
            {filteredTickets.length}
          </strong>{" "}
          tickets
        </span>
        <div className="flex items-center gap-2">
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-primary)]"
          >
            <option value={25}>25 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
          </select>
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            Prev
          </button>
          <span className="tabular-nums">
            Page {currentPage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
      </div>
      )}

      <JiraTicketModal
        ticketKey={modalTicketKey}
        today={today}
        onClose={() => setModalTicketKey(null)}
        onUpdated={() => loadTickets(false)}
      />
    </div>
  );
}
