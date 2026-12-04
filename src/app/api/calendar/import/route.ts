import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { CALENDAR_STATUSES, CalendarStatus } from "@/lib/calendar";
import { batchUpsertEntries } from "@/lib/calendar-repo";
import { logActivity } from "@/lib/activity";

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseBool(val: string | undefined): boolean {
  if (!val) return false;
  const v = val.trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes" || v === "y";
}

function normalizeDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  // Support DD/MM/YYYY or DD-MM-YYYY
  const m = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const csvText = typeof body.csv === "string" ? body.csv : "";
    if (!csvText.trim()) {
      return NextResponse.json({ error: "CSV content is empty" }, { status: 400 });
    }

    const lines = csvText
      .split(/\r?\n/)
      .map((l: string) => l.trim())
      .filter((l: string) => l.length > 0);

    if (lines.length < 2) {
      return NextResponse.json(
        { error: "CSV must include a header row and at least one data row" },
        { status: 400 }
      );
    }

    const headerCols = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const dateIdx = headerCols.findIndex((h) => h.includes("date") && !h.includes("compoff") && !h.includes("comp_off") && !h.includes("source"));
    const statusIdx = headerCols.findIndex((h) => h.includes("status"));
    const compOffSourceIdx = headerCols.findIndex(
      (h) =>
        h === "compoffsourcedate" ||
        h === "comp_off_source_date" ||
        h.includes("compoff") ||
        h.includes("comp_off")
    );
    const inIdx = headerCols.findIndex(
      (h) => h === "intime" || h === "in time" || h === "in" || h === "check_in"
    );
    const outIdx = headerCols.findIndex(
      (h) =>
        h === "outtime" || h === "out time" || h === "out" || h === "check_out"
    );
    const ecIdx = headerCols.findIndex(
      (h) => h.includes("early") || h === "ec"
    );
    const lcIdx = headerCols.findIndex(
      (h) => h.includes("late") || h === "lc"
    );
    const creditOverrideIdx = headerCols.findIndex(
      (h) =>
        h === "creditoverride" ||
        h === "credit_override" ||
        h === "credit override"
    );
    const noteIdx = headerCols.findIndex((h) => h.includes("note"));

    if (dateIdx === -1 || statusIdx === -1) {
      return NextResponse.json(
        { error: "CSV header must contain 'Date' and 'Status' columns" },
        { status: 400 }
      );
    }

    const byDate = new Map<
      string,
      {
        date: string;
        status: CalendarStatus;
        note: string;
        earlyCheckout: boolean;
        lateCheckin: boolean;
        checkIn?: string;
        checkOut?: string;
        compOffSourceDate?: string;
        creditOverride?: number | null;
      }
    >();
    const skipped: string[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const iso = normalizeDate(cols[dateIdx] ?? "");
      const status = (cols[statusIdx] ?? "").trim() as CalendarStatus;

      if (!iso || !CALENDAR_STATUSES.includes(status)) {
        skipped.push(`Row ${i + 1}: invalid date or status`);
        continue;
      }

      const rawSource =
        compOffSourceIdx !== -1 ? (cols[compOffSourceIdx] ?? "").trim() : "";
      const compOffSourceDate =
        status === "CO-" && rawSource ? (normalizeDate(rawSource) ?? "") : "";
      const rawCreditOverride =
        creditOverrideIdx !== -1 ? (cols[creditOverrideIdx] ?? "").trim() : "";
      const parsedCreditOverride =
        rawCreditOverride !== "" && !Number.isNaN(Number(rawCreditOverride))
          ? Number(rawCreditOverride)
          : null;

      byDate.set(iso, {
        date: iso,
        status,
        checkIn: inIdx !== -1 ? (cols[inIdx] ?? "").trim() : "",
        checkOut: outIdx !== -1 ? (cols[outIdx] ?? "").trim() : "",
        compOffSourceDate,
        creditOverride: parsedCreditOverride,
        earlyCheckout: ecIdx !== -1 ? parseBool(cols[ecIdx]) : false,
        lateCheckin: lcIdx !== -1 ? parseBool(cols[lcIdx]) : false,
        note: noteIdx !== -1 ? cols[noteIdx] ?? "" : "",
      });
    }

    const entries = Array.from(byDate.values());

    if (entries.length === 0) {
      return NextResponse.json(
        { error: "No valid rows found in CSV", skipped },
        { status: 400 }
      );
    }

    await batchUpsertEntries(user.userId, entries);
    await logActivity(user.userId, "import", `Imported ${entries.length} calendar entries from CSV`);
    return NextResponse.json({
      ok: true,
      imported: entries.length,
      skipped,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to import CSV";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
