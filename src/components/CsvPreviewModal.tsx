"use client";

import { useState } from "react";
import { Check, FileSpreadsheet, Loader2, X } from "lucide-react";

interface CsvPreviewModalProps {
  open: boolean;
  title: string;
  csvText: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function CsvPreviewModal({
  open,
  title,
  csvText,
  onClose,
  onConfirm,
}: CsvPreviewModalProps) {
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const headers = (lines[0] || "").split(",").map((h) => h.trim());
  const previewRows = lines.slice(1, 16).map((l) => l.split(","));
  const totalRows = Math.max(0, lines.length - 1);

  return (
    <div className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-main)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-sky-400" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Dry-Run CSV Import Preview · {title}
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                {totalRows} data row(s) detected · Showing first{" "}
                {previewRows.length}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {totalRows === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-main)] p-6 text-center text-xs text-rose-400">
              No data rows found in CSV.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    {headers.map((h, i) => (
                      <th key={i} className="px-3 py-2 whitespace-nowrap">
                        {h || `Col ${i + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-main)]">
                  {previewRows.map((cols, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-1.5 text-[var(--text-muted)]">
                        {idx + 1}
                      </td>
                      {headers.map((_, cIdx) => (
                        <td
                          key={cIdx}
                          className="max-w-[180px] truncate px-3 py-1.5 text-[var(--text-primary)]"
                        >
                          {cols[cIdx] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-main)] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--border-main)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || totalRows === 0}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            Confirm Import ({totalRows} rows)
          </button>
        </div>
      </div>
    </div>
  );
}
