"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Building2, Check, Loader2, Lock, X } from "lucide-react";

interface ComparisonRow {
  key: string;
  label: string;
  currentValue: unknown;
  targetValue: unknown;
  locked: boolean;
  changed: boolean;
}

interface OrgComparisonModalProps {
  open: boolean;
  orgId: string | null;
  deptId: string | null;
  orgName: string;
  deptName?: string;
  onClose: () => void;
  onApplied: () => Promise<void>;
}

function formatCompareValue(val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

export function OrgComparisonModal({
  open,
  orgId,
  deptId,
  orgName,
  deptName,
  onClose,
  onApplied,
}: OrgComparisonModalProps) {
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [rows, setRows] = useState<ComparisonRow[]>([]);
  const [preserveOpeningBalance, setPreserveOpeningBalance] = useState(true);
  const [onlyShowChanges, setOnlyShowChanges] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    fetch("/api/org/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "preview", orgId, deptId }),
    })
      .then((r) => r.json())
      .then((json) => {
        if (json.error) throw new Error(json.error);
        setRows(Array.isArray(json.rows) ? json.rows : []);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load comparison");
      })
      .finally(() => setLoading(false));
  }, [open, orgId, deptId]);

  if (!open) return null;

  const visibleRows = onlyShowChanges ? rows.filter((r) => r.changed || r.locked) : rows;
  const changedCount = rows.filter((r) => r.changed).length;

  const handleConfirm = async (applyOrgConfig: boolean) => {
    setApplying(true);
    setError(null);
    try {
      const res = await fetch("/api/org/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "apply",
          orgId,
          deptId,
          applyOrgConfig,
          preserveOpeningBalance,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to apply organization");
      await onApplied();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="animate-pa-pop flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-main)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Building2 className="h-5 w-5 text-indigo-400" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Compare Configuration Before Applying
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Target: <strong className="text-[var(--text-primary)]">{orgName}</strong>
                {deptName ? ` · ${deptName}` : ""} ({changedCount} difference
                {changedCount === 1 ? "" : "s"})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-main)] bg-[var(--bg-subtle)] px-5 py-2.5 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={onlyShowChanges}
              onChange={(e) => setOnlyShowChanges(e.target.checked)}
              className="rounded"
            />
            Show only differences & locked rules
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={preserveOpeningBalance}
              onChange={(e) => setPreserveOpeningBalance(e.target.checked)}
              className="rounded"
            />
            Preserve my current Opening Leave Balance
          </label>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {error && (
            <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex h-44 items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Comparing current settings with organization rules...
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[var(--border-main)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-3.5 py-2.5">Rule / Setting</th>
                    <th className="px-3.5 py-2.5">Your Current Value</th>
                    <th className="px-3.5 py-2.5">Org / Dept Value</th>
                    <th className="px-3.5 py-2.5 text-right">Policy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-main)]">
                  {visibleRows.map((row) => (
                    <tr
                      key={row.key}
                      className={row.changed ? "bg-indigo-500/5" : ""}
                    >
                      <td className="px-3.5 py-2 font-medium text-[var(--text-primary)]">
                        {row.label}
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                        {formatCompareValue(row.currentValue)}
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[11px]">
                        <span
                          className={
                            row.changed
                              ? "font-semibold text-indigo-400"
                              : "text-[var(--text-muted)]"
                          }
                        >
                          {row.changed && (
                            <ArrowRight className="mr-1 inline h-3 w-3" />
                          )}
                          {formatCompareValue(row.targetValue)}
                        </span>
                      </td>
                      <td className="px-3.5 py-2 text-right">
                        {row.locked ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                            <Lock className="h-2.5 w-2.5" />
                            Locked
                          </span>
                        ) : row.changed ? (
                          <span className="rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-400">
                            Different
                          </span>
                        ) : (
                          <span className="text-[10px] text-[var(--text-muted)]">
                            Same
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-main)] px-5 py-3.5">
          <p className="text-[11px] text-[var(--text-muted)]">
            Locked rules always apply when you join an organization/department.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={applying || loading}
              onClick={() => handleConfirm(false)}
              className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              Keep My Current Settings
            </button>
            <button
              type="button"
              disabled={applying || loading}
              onClick={() => handleConfirm(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {applying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              Apply Org / Dept Config
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
