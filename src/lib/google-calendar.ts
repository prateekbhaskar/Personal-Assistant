import { addDays, CalendarStatus } from "./calendar";
import { getDb } from "./db";

export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
] as const;

export interface GoogleCalendarStatus {
  connected: boolean;
  scope: string;
  hasRefreshToken: boolean;
  expiresAt: string;
  updatedAt: string;
}

interface TokenRow {
  user_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  scope: string;
  connected_at: string;
  updated_at: string;
}

export function hasCalendarScope(scope: string | undefined): boolean {
  if (!scope) return false;
  return (
    scope.includes("https://www.googleapis.com/auth/calendar.readonly") ||
    scope.includes("https://www.googleapis.com/auth/calendar.events") ||
    scope.includes("https://www.googleapis.com/auth/calendar")
  );
}

export async function saveGoogleCalendarTokens(
  userId: string,
  params: {
    accessToken: string;
    refreshToken?: string;
    expiresIn?: number;
    scope?: string;
  }
) {
  const db = await getDb();
  const now = new Date().toISOString();
  const expiresAt = new Date(
    Date.now() + Math.max(60, params.expiresIn ?? 3600) * 1000
  ).toISOString();

  const existing = await db
    .prepare(
      "SELECT refresh_token, connected_at FROM google_calendar_tokens WHERE user_id = ?"
    )
    .get<{ refresh_token: string; connected_at: string }>(userId);

  const nextRefreshToken =
    params.refreshToken && params.refreshToken.trim()
      ? params.refreshToken.trim()
      : existing?.refresh_token ?? "";

  await db
    .prepare(
      `
    INSERT INTO google_calendar_tokens (
      user_id, access_token, refresh_token, expires_at, scope, connected_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      access_token = excluded.access_token,
      refresh_token = excluded.refresh_token,
      expires_at = excluded.expires_at,
      scope = excluded.scope,
      updated_at = excluded.updated_at
  `
    )
    .run(
      userId,
      params.accessToken,
      nextRefreshToken,
      expiresAt,
      params.scope ?? GOOGLE_CALENDAR_SCOPES.join(" "),
      existing?.connected_at ?? now,
      now
    );
}

export async function getGoogleCalendarStatus(
  userId: string
): Promise<GoogleCalendarStatus> {
  const db = await getDb();
  const row = await db
    .prepare(
      "SELECT user_id, access_token, refresh_token, expires_at, scope, connected_at, updated_at FROM google_calendar_tokens WHERE user_id = ?"
    )
    .get<TokenRow>(userId);

  if (!row || !row.access_token) {
    return {
      connected: false,
      scope: "",
      hasRefreshToken: false,
      expiresAt: "",
      updatedAt: "",
    };
  }

  return {
    connected: true,
    scope: row.scope,
    hasRefreshToken: Boolean(row.refresh_token),
    expiresAt: row.expires_at,
    updatedAt: row.updated_at,
  };
}

export async function getValidGoogleCalendarToken(
  userId: string
): Promise<string | null> {
  const db = await getDb();
  const row = await db
    .prepare(
      "SELECT user_id, access_token, refresh_token, expires_at, scope, connected_at, updated_at FROM google_calendar_tokens WHERE user_id = ?"
    )
    .get<TokenRow>(userId);

  if (!row || !row.access_token) return null;

  const expiresMs = Date.parse(row.expires_at);
  if (Number.isFinite(expiresMs) && expiresMs - Date.now() > 60_000) {
    return row.access_token;
  }

  if (!row.refresh_token) {
    return row.access_token;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: row.refresh_token,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) return null;

  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!json.access_token) return null;

  await saveGoogleCalendarTokens(userId, {
    accessToken: json.access_token,
    expiresIn: json.expires_in,
    scope: json.scope ?? row.scope,
  });

  return json.access_token;
}

export async function verifyGoogleCalendarConnection(userId: string): Promise<{
  verified: boolean;
  calendarCount?: number;
  error?: string;
}> {
  const token = await getValidGoogleCalendarToken(userId);
  if (!token) {
    return { verified: false, error: "No valid Google Calendar token found" };
  }

  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=20",
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );
  if (!res.ok) {
    const text = await res.text();
    return {
      verified: false,
      error: `Google Calendar API error (${res.status}): ${text.slice(0, 180)}`,
    };
  }

  const data = (await res.json()) as { items?: unknown[] };
  return {
    verified: true,
    calendarCount: Array.isArray(data.items) ? data.items.length : 0,
  };
}

export async function disconnectGoogleCalendar(userId: string) {
  const db = await getDb();
  const row = await db
    .prepare(
      "SELECT access_token FROM google_calendar_tokens WHERE user_id = ?"
    )
    .get<{ access_token: string }>(userId);

  if (row?.access_token) {
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(
          row.access_token
        )}`,
        { method: "POST" }
      );
    } catch {
      // Best-effort revoke; always delete local token row.
    }
  }

  await db
    .prepare("DELETE FROM google_calendar_tokens WHERE user_id = ?")
    .run(userId);
}

export interface GoogleCalendarListItem {
  id: string;
  summary: string;
  primary: boolean;
  accessRole: string;
}

export async function listGoogleCalendars(
  userId: string
): Promise<GoogleCalendarListItem[]> {
  const token = await getValidGoogleCalendarToken(userId);
  if (!token) return [];

  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=writer",
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );
  if (!res.ok) return [];
  const json = (await res.json()) as {
    items?: Array<{
      id?: string;
      summary?: string;
      primary?: boolean;
      accessRole?: string;
    }>;
  };
  return (json.items ?? [])
    .filter((i) => Boolean(i.id))
    .map((i) => ({
      id: i.id!,
      summary: i.summary || i.id!,
      primary: Boolean(i.primary),
      accessRole: i.accessRole || "writer",
    }));
}

const STATUS_DISPLAY_LABEL: Record<CalendarStatus, string> = {
  WFO: "Working in Office",
  WFH: "Working from Home",
  WO: "Week Off",
  Holiday: "Holiday",
  Leave: "Out of Office (Leave)",
  HD: "Half Day",
  "CO+": "Comp Off+",
  "CO-": "Out of Office (Comp Off)",
};

function buildWorkspaceStatusPayload(
  date: string,
  status: CalendarStatus,
  note: string
): Record<string, unknown> {
  const nextDate = addDays(date, 1);
  if (status === "WFH") {
    return {
      eventType: "workingLocation",
      summary: note ? `Working from Home — ${note}` : "Working from Home",
      start: { date },
      end: { date: nextDate },
      transparency: "transparent",
      visibility: "public",
      workingLocationProperties: {
        type: "homeOffice",
        homeOffice: {},
      },
    };
  }
  if (status === "WFO") {
    return {
      eventType: "workingLocation",
      summary: note ? `Working in Office — ${note}` : "Working in Office",
      start: { date },
      end: { date: nextDate },
      transparency: "transparent",
      visibility: "public",
      workingLocationProperties: {
        type: "officeLocation",
        officeLocation: { label: "Office" },
      },
    };
  }
  if (status === "HD" || status === "CO+") {
    const label = status === "HD" ? "Half Day" : "Comp Off+";
    return {
      eventType: "workingLocation",
      summary: note ? `${label} — ${note}` : label,
      start: { date },
      end: { date: nextDate },
      transparency: "transparent",
      visibility: "public",
      workingLocationProperties: {
        type: "customLocation",
        customLocation: { label: note ? `${label}: ${note}` : label },
      },
    };
  }
  // Leave, CO-, Holiday -> outOfOffice (requires dateTime)
  const label = STATUS_DISPLAY_LABEL[status] || status;
  return {
    eventType: "outOfOffice",
    summary: note ? `${label} — ${note}` : label,
    start: { dateTime: `${date}T00:00:00Z` },
    end: { dateTime: `${nextDate}T00:00:00Z` },
    transparency: "transparent",
    visibility: "public",
    outOfOfficeProperties: {
      autoDeclineMode: "declineNone",
    },
  };
}

function buildPersonalFallbackPayload(
  date: string,
  status: CalendarStatus,
  note: string
): Record<string, unknown> {
  const nextDate = addDays(date, 1);
  const label = STATUS_DISPLAY_LABEL[status] || status;
  return {
    eventType: "default",
    summary: `[${status}] ${label}${note ? ` — ${note}` : ""}`,
    description:
      "Attendance status synced from Personal Assistant (marked Free so it does not block meetings).",
    start: { date },
    end: { date: nextDate },
    transparency: "transparent",
    visibility: "public",
  };
}

export async function syncAttendanceStatusToGoogleCalendar(
  userId: string,
  params: {
    date: string;
    status: CalendarStatus;
    note?: string;
    calendarId?: string;
    existingEventId?: string;
  }
): Promise<{
  ok: boolean;
  eventId: string;
  mode: "workspace" | "personal_fallback" | "deleted" | "skipped";
  error?: string;
}> {
  const token = await getValidGoogleCalendarToken(userId);
  if (!token) {
    return {
      ok: false,
      eventId: params.existingEventId ?? "",
      mode: "skipped",
      error: "Google Calendar is not connected",
    };
  }

  const calId = encodeURIComponent(params.calendarId || "primary");
  const eventsUrl = `https://www.googleapis.com/calendar/v3/calendars/${calId}/events`;

  if (params.existingEventId) {
    // Delete previous status event cleanly (Google eventType is immutable across status switches)
    await fetch(
      `${eventsUrl}/${encodeURIComponent(params.existingEventId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }
    ).catch(() => undefined);
  } else {
    // Deduplicate any pre-existing workingLocation / outOfOffice / synced status events on this date
    const nextDate = addDays(params.date, 1);
    const listUrl = `${eventsUrl}?${new URLSearchParams({
      timeMin: `${params.date}T00:00:00Z`,
      timeMax: `${nextDate}T00:00:00Z`,
      singleEvents: "true",
      maxResults: "25",
    }).toString()}`;
    try {
      const existingRes = await fetch(listUrl, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (existingRes.ok) {
        const existingData = (await existingRes.json()) as {
          items?: Array<{
            id?: string;
            eventType?: string;
            summary?: string;
            start?: { date?: string; dateTime?: string };
          }>;
        };
        const statusPrefixRe = /^\[(WFO|WFH|WO|Holiday|Leave|HD|CO\+|CO-)\]/;
        for (const item of existingData.items ?? []) {
          if (!item.id) continue;
          const itemDate =
            item.start?.date ?? item.start?.dateTime?.slice(0, 10) ?? "";
          if (itemDate !== params.date) continue;
          const isStatusType =
            item.eventType === "workingLocation" ||
            item.eventType === "outOfOffice" ||
            statusPrefixRe.test(item.summary || "");
          if (isStatusType) {
            await fetch(`${eventsUrl}/${encodeURIComponent(item.id)}`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${token}` },
            }).catch(() => undefined);
          }
        }
      }
    } catch {
      // Best-effort deduplication
    }
  }

  if (params.status === "WO") {
    return { ok: true, eventId: "", mode: "deleted" };
  }

  const note = (params.note || "").trim();

  // 1. Try native Google Workspace status (workingLocation / outOfOffice)
  const wsPayload = buildWorkspaceStatusPayload(params.date, params.status, note);
  const wsRes = await fetch(eventsUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(wsPayload),
  });

  if (wsRes.ok) {
    const created = (await wsRes.json()) as { id?: string };
    return {
      ok: true,
      eventId: created.id ?? "",
      mode: "workspace",
    };
  }

  // 2. Fallback for personal @gmail.com accounts (or non-primary calendars): Free all-day status event
  if (wsRes.status === 400 || wsRes.status === 403) {
    const fbPayload = buildPersonalFallbackPayload(
      params.date,
      params.status,
      note
    );
    const fbRes = await fetch(eventsUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(fbPayload),
    });
    if (fbRes.ok) {
      const created = (await fbRes.json()) as { id?: string };
      return {
        ok: true,
        eventId: created.id ?? "",
        mode: "personal_fallback",
      };
    }
    const errText = await fbRes.text();
    return {
      ok: false,
      eventId: "",
      mode: "skipped",
      error: `Google Calendar error (${fbRes.status}): ${errText.slice(0, 160)}`,
    };
  }

  const errText = await wsRes.text();
  return {
    ok: false,
    eventId: "",
    mode: "skipped",
    error: `Google Calendar error (${wsRes.status}): ${errText.slice(0, 160)}`,
  };
}

export interface GoogleCalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end: string;
  isAllDay: boolean;
  durationMinutes: number;
  hangoutLink: string;
  htmlLink: string;
  eventType: string;
}

export async function listGoogleCalendarEvents(
  userId: string,
  params: {
    calendarId?: string;
    startDate: string;
    endDate: string;
  }
): Promise<{
  connected: boolean;
  events: GoogleCalendarEventItem[];
  error?: string;
}> {
  const token = await getValidGoogleCalendarToken(userId);
  if (!token) {
    return { connected: false, events: [] };
  }

  const calId = encodeURIComponent(params.calendarId || "primary");
  const endExclusive = addDays(params.endDate, 1);
  const url = `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?${new URLSearchParams(
    {
      timeMin: `${params.startDate}T00:00:00Z`,
      timeMax: `${endExclusive}T00:00:00Z`,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "50",
    }
  ).toString()}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text();
    return {
      connected: true,
      events: [],
      error: `Google Calendar error (${res.status}): ${errText.slice(0, 160)}`,
    };
  }

  const data = (await res.json()) as {
    items?: Array<{
      id?: string;
      summary?: string;
      status?: string;
      eventType?: string;
      hangoutLink?: string;
      htmlLink?: string;
      start?: { date?: string; dateTime?: string };
      end?: { date?: string; dateTime?: string };
    }>;
  };

  const statusPrefixRe = /^\[(WFO|WFH|WO|Holiday|Leave|HD|CO\+|CO-)\]/;
  const events: GoogleCalendarEventItem[] = [];

  for (const item of data.items ?? []) {
    if (!item.id || item.status === "cancelled") continue;
    if (
      item.eventType === "workingLocation" ||
      item.eventType === "outOfOffice" ||
      statusPrefixRe.test(item.summary || "")
    ) {
      continue;
    }

    const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
    const start = item.start?.dateTime ?? item.start?.date ?? "";
    const end = item.end?.dateTime ?? item.end?.date ?? "";
    let durationMinutes = 0;
    if (!isAllDay && start && end) {
      const diffMs = Date.parse(end) - Date.parse(start);
      if (Number.isFinite(diffMs) && diffMs > 0) {
        durationMinutes = Math.round(diffMs / 60000);
      }
    }

    events.push({
      id: item.id,
      summary: item.summary || "(No title)",
      start,
      end,
      isAllDay,
      durationMinutes,
      hangoutLink: item.hangoutLink || "",
      htmlLink: item.htmlLink || "",
      eventType: item.eventType || "default",
    });
  }

  return { connected: true, events };
}

export interface GoogleHolidaySuggestion {
  date: string;
  summary: string;
  calendarSummary: string;
}

export async function listGoogleHolidays(
  userId: string,
  params: { startDate: string; endDate: string }
): Promise<{ connected: boolean; holidays: GoogleHolidaySuggestion[] }> {
  const token = await getValidGoogleCalendarToken(userId);
  if (!token) {
    return { connected: false, holidays: [] };
  }

  const calListRes = await fetch(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=50",
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );
  if (!calListRes.ok) {
    return { connected: true, holidays: [] };
  }

  const calListJson = (await calListRes.json()) as {
    items?: Array<{ id?: string; summary?: string }>;
  };
  const holidayCals = (calListJson.items ?? []).filter(
    (c) =>
      c.id &&
      (c.id.includes("#holiday@group.v.calendar.google.com") ||
        (c.summary || "").toLowerCase().includes("holiday"))
  );

  if (holidayCals.length === 0) {
    return { connected: true, holidays: [] };
  }

  const endExclusive = addDays(params.endDate, 1);
  const byDate = new Map<string, GoogleHolidaySuggestion>();

  for (const cal of holidayCals.slice(0, 3)) {
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      cal.id!
    )}/events?${new URLSearchParams({
      timeMin: `${params.startDate}T00:00:00Z`,
      timeMax: `${endExclusive}T00:00:00Z`,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "50",
    }).toString()}`;

    const evRes = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!evRes.ok) continue;

    const evJson = (await evRes.json()) as {
      items?: Array<{
        summary?: string;
        status?: string;
        start?: { date?: string; dateTime?: string };
      }>;
    };

    for (const item of evJson.items ?? []) {
      if (item.status === "cancelled" || !item.summary) continue;
      const d = item.start?.date ?? item.start?.dateTime?.slice(0, 10) ?? "";
      if (!d || d < params.startDate || d > params.endDate) continue;
      if (!byDate.has(d)) {
        byDate.set(d, {
          date: d,
          summary: item.summary,
          calendarSummary: cal.summary || "Holidays",
        });
      }
    }
  }

  return {
    connected: true,
    holidays: Array.from(byDate.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    ),
  };
}

export interface PulledGoogleStatusItem {
  date: string;
  status: CalendarStatus;
  note: string;
  googleEventId: string;
}

export async function pullStatusesFromGoogleCalendar(
  userId: string,
  params: { calendarId?: string; startDate: string; endDate: string }
): Promise<{
  connected: boolean;
  items: PulledGoogleStatusItem[];
  error?: string;
}> {
  const token = await getValidGoogleCalendarToken(userId);
  if (!token) {
    return { connected: false, items: [] };
  }

  const calId = encodeURIComponent(params.calendarId || "primary");
  const endExclusive = addDays(params.endDate, 1);
  const url = `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?${new URLSearchParams(
    {
      timeMin: `${params.startDate}T00:00:00Z`,
      timeMax: `${endExclusive}T00:00:00Z`,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
    }
  ).toString()}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text();
    return {
      connected: true,
      items: [],
      error: `Google Calendar error (${res.status}): ${errText.slice(0, 160)}`,
    };
  }

  const data = (await res.json()) as {
    items?: Array<{
      id?: string;
      summary?: string;
      status?: string;
      eventType?: string;
      start?: { date?: string; dateTime?: string };
      workingLocationProperties?: {
        type?: string;
        customLocation?: { label?: string };
      };
    }>;
  };

  const byDate = new Map<string, PulledGoogleStatusItem>();
  const prefixRe = /^\[(WFO|WFH|Holiday|Leave|HD|CO\+|CO-)\]\s*/;

  for (const item of data.items ?? []) {
    if (!item.id || item.status === "cancelled") continue;
    const d = item.start?.date ?? item.start?.dateTime?.slice(0, 10) ?? "";
    if (!d || d < params.startDate || d > params.endDate) continue;

    let mapped: CalendarStatus | null = null;
    let note = "";

    if (item.eventType === "workingLocation") {
      const wlType = item.workingLocationProperties?.type;
      const label = (
        item.workingLocationProperties?.customLocation?.label ||
        item.summary ||
        ""
      ).toLowerCase();
      if (wlType === "homeOffice") mapped = "WFH";
      else if (wlType === "officeLocation") mapped = "WFO";
      else if (label.includes("half")) mapped = "HD";
      else if (label.includes("comp")) mapped = "CO+";
      else {
        mapped = "WFO";
        note = item.workingLocationProperties?.customLocation?.label || "";
      }
    } else if (item.eventType === "outOfOffice") {
      const s = (item.summary || "").toLowerCase();
      if (s.includes("holiday")) mapped = "Holiday";
      else if (s.includes("comp")) mapped = "CO-";
      else mapped = "Leave";
      note = item.summary || "";
    } else if (item.summary && prefixRe.test(item.summary)) {
      const m = prefixRe.exec(item.summary);
      if (m) {
        mapped = m[1] as CalendarStatus;
      }
    }

    if (mapped) {
      byDate.set(d, {
        date: d,
        status: mapped,
        note,
        googleEventId: item.id,
      });
    }
  }

  return {
    connected: true,
    items: Array.from(byDate.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    ),
  };
}
