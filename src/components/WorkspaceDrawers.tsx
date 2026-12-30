"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  Check,
  History,
  Loader2,
  Pin,
  RefreshCw,
  Save,
  StickyNote,
  X,
} from "lucide-react";
import type { ActivityLogEntry } from "@/lib/activity";

interface ScratchpadDrawerProps {
  open: boolean;
  initialDate: string;
  onClose: () => void;
}

export function ScratchpadDrawer({
  open,
  initialDate,
  onClose,
}: ScratchpadDrawerProps) {
  const [date, setDate] = useState(initialDate);
  const [activeTab, setActiveTab] = useState<"pinned" | "daily">("daily");
  const [pinned, setPinned] = useState("");
  const [pinnedUpdatedAt, setPinnedUpdatedAt] = useState<string | null>(null);
  const [daily, setDaily] = useState("");
  const [dailyUpdatedAt, setDailyUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && initialDate) {
      setDate(initialDate);
    }
  }, [open, initialDate]);

  const fetchNotes = useCallback(async (targetDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/notes?date=${encodeURIComponent(targetDate)}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to load notes");
      }
      const data = await res.json();
      setPinned(data.pinned ?? "");
      setPinnedUpdatedAt(data.pinnedUpdatedAt ?? null);
      setDaily(data.daily ?? "");
      setDailyUpdatedAt(data.dailyUpdatedAt ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load notes");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && date) {
      fetchNotes(date);
    }
  }, [open, date, fetchNotes]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    setError(null);
    const noteKey = activeTab === "pinned" ? "pinned" : date;
    const content = activeTab === "pinned" ? pinned : daily;
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteKey, content }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to save note");
      }
      const data = await res.json();
      if (activeTab === "pinned") {
        setPinnedUpdatedAt(data.updatedAt ?? new Date().toISOString());
      } else {
        setDailyUpdatedAt(data.updatedAt ?? new Date().toISOString());
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save note");
    } finally {
      setSaving(false);
    }
  }, [activeTab, date, pinned, daily]);

  if (!open) return null;

  const activeContent = activeTab === "pinned" ? pinned : daily;
  const activeUpdated =
    activeTab === "pinned" ? pinnedUpdatedAt : dailyUpdatedAt;

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[1px]">
      <div className="animate-pa-slide-left flex h-full w-full max-w-md flex-col border-l border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-main)] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <StickyNote className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Scratchpad & Quick Notes
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-[var(--bg-app)] hover:text-[var(--text-primary)]"
            aria-label="Close scratchpad"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[var(--border-main)] px-4 py-2.5">
          <button
            type="button"
            onClick={() => setActiveTab("daily")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              activeTab === "daily"
                ? "bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/40"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-app)]"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Daily Note
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("pinned")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              activeTab === "pinned"
                ? "bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/40"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-app)]"
            }`}
          >
            <Pin className="h-3.5 w-3.5" />
            Pinned Global
          </button>

          {activeTab === "daily" && (
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="ml-auto rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-xs text-[var(--text-primary)]"
            />
          )}
        </div>

        <div className="flex flex-1 flex-col p-4">
          {error && (
            <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex flex-1 items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading notes...
            </div>
          ) : (
            <textarea
              value={activeContent}
              onChange={(e) =>
                activeTab === "pinned"
                  ? setPinned(e.target.value)
                  : setDaily(e.target.value)
              }
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                  e.preventDefault();
                  handleSave();
                }
              }}
              placeholder={
                activeTab === "pinned"
                  ? "Write persistent reminders, links, Jira snippets, or cycle goals..."
                  : `Notes for ${date} (meeting takeaways, blockers, follow-ups)...`
              }
              className="flex-1 resize-none rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-indigo-500 focus:outline-none"
            />
          )}

          <div className="mt-3 flex items-center justify-between">
            <span className="text-[11px] text-[var(--text-muted)]">
              {activeUpdated
                ? `Updated ${new Date(activeUpdated).toLocaleString()}`
                : "Not saved yet · Cmd/Ctrl+S"}
            </span>
            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : savedFlash ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {savedFlash ? "Saved" : "Save Note"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ActivityDrawerProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORY_COLORS: Record<string, string> = {
  attendance: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  jira: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  google: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  import: "bg-purple-500/15 text-purple-400 border-purple-500/30",
  backup: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
  recurring: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
};

export function ActivityDrawer({ open, onClose }: ActivityDrawerProps) {
  const [entries, setEntries] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const [error, setError] = useState<string | null>(null);

  const fetchActivity = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/activity", { cache: "no-store" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to load activity log");
      }
      const data = await res.json();
      setEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load activity log"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      fetchActivity();
    }
  }, [open, fetchActivity]);

  if (!open) return null;

  const categories = ["all", "attendance", "jira", "google", "import", "backup", "recurring"];
  const visibleEntries =
    filter === "all"
      ? entries
      : entries.filter((e) => e.category.toLowerCase() === filter);

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[1px]">
      <div className="animate-pa-slide-left flex h-full w-full max-w-md flex-col border-l border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-main)] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Recent Activity & Sync Log
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={fetchActivity}
              disabled={loading}
              className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-[var(--bg-app)] hover:text-[var(--text-primary)] disabled:opacity-50"
              aria-label="Refresh activity log"
              title="Refresh"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-[var(--bg-app)] hover:text-[var(--text-primary)]"
              aria-label="Close activity log"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-main)] px-4 py-2.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                filter === cat
                  ? "bg-indigo-500/20 text-indigo-400 ring-1 ring-indigo-500/40"
                  : "bg-[var(--bg-app)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {error && (
            <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
              {error}
            </div>
          )}

          {loading && entries.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading activity...
            </div>
          ) : visibleEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-main)] p-6 text-center text-xs text-[var(--text-muted)]">
              No activity recorded yet for this filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleEntries.map((item) => {
                const badgeClass =
                  CATEGORY_COLORS[item.category.toLowerCase()] ??
                  "bg-zinc-500/15 text-zinc-400 border-zinc-500/30";
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${badgeClass}`}
                      >
                        {item.category}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {new Date(item.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-primary)]">
                      {item.message}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
