export const DAILY_STATUSES = ["Todo", "Progress", "Done", "Postponed"] as const;
export type DailyStatus = (typeof DAILY_STATUSES)[number];

export const WORKLOG_TYPES = [
  "Ticket",
  "Daily Task",
  "DSM",
  "Support",
  "Adhoc",
  "Bug",
  "Meeting",
  "Release",
  "Monitoring",
  "Leave",
  "Holiday",
] as const;

export const WORKLOG_PARTNERS = [
  "Ticket Development",
  "Wealth",
  "Jira / Gantt Update",
  "Development",
  "Adhoc task",
  "Meeting",
  "Support",
  "Planned",
  "Unplanned",
] as const;

export const JIRA_BASE_URL = "https://liquiloans.atlassian.net/browse/";

export interface DailyWorklogRow {
  id: number;
  date: string;
  task: string;
  status: DailyStatus;
  ticket: string;
  comment: string;
  minutes: number;
  promoted_worklog_id: number | null;
  promoted_jira_worklog_id?: string | null;
  promoted_link?: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorklogRow {
  id: number;
  date: string;
  type: string;
  partner: string;
  remarks: string;
  minutes: number;
  link: string;
  jira_worklog_id: string | null;
  jira_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ComputedWorklogRow extends WorklogRow {
  dayTotalMinutes: number;
  ticketTotalMinutes: number;
  ticketCount: number;
}

export function formatMinutes(mins: number): string {
  const total = Math.max(0, Math.round(mins));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function parseDurationToMinutes(raw: string | number): number {
  if (typeof raw === "number") return Math.max(0, Math.round(raw));
  const s = raw.trim().toLowerCase();
  if (!s) return 0;

  // HH:MM format
  const colon = s.match(/^(\d+):(\d{1,2})$/);
  if (colon) {
    return Number(colon[1]) * 60 + Number(colon[2]);
  }

  // "1h 30m", "2h", "45m", "1.5h"
  let total = 0;
  let matched = false;
  const hMatch = s.match(/(\d+(?:\.\d+)?)\s*h/);
  if (hMatch) {
    total += Math.round(parseFloat(hMatch[1]) * 60);
    matched = true;
  }
  const mMatch = s.match(/(\d+(?:\.\d+)?)\s*m/);
  if (mMatch) {
    total += Math.round(parseFloat(mMatch[1]));
    matched = true;
  }
  if (matched) return Math.max(0, total);

  // Plain number: treat <= 12 as hours if decimal (e.g. "1.5"), else minutes
  const num = parseFloat(s);
  if (Number.isNaN(num)) return 0;
  if (s.includes(".") && num <= 16) {
    return Math.round(num * 60);
  }
  return Math.round(num);
}

export function buildJiraUrl(ticketOrLink: string): string {
  const s = ticketOrLink.trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (/^\d+$/.test(s)) return `${JIRA_BASE_URL}WP-${s}`;
  if (/^[a-zA-Z]+-\d+$/.test(s)) return `${JIRA_BASE_URL}${s.toUpperCase()}`;
  return "";
}

export function extractTicketKey(linkOrTicket: string): string {
  const s = linkOrTicket.trim();
  if (!s) return "";
  const m = s.match(/\/browse\/([A-Z]+-\d+)/i);
  if (m) return m[1].toUpperCase();
  if (/^\d+$/.test(s)) return `WP-${s}`;
  return s;
}

export function parseCsvLine(line: string): string[] {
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

export function normalizeCsvDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}
