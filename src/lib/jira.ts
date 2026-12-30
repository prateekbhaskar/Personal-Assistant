import { getDb } from "./db";

export interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
  defaultProjectKey: string;
  currentUserDisplayName?: string;
}

export interface JiraCachedTicket {
  ticket_key: string;
  summary: string;
  status: string;
  priority: string;
  issue_type: string;
  assignee: string;
  updated_at: string;
  url: string;
  original_estimate: string;
  time_spent: string;
  original_estimate_seconds: number;
  time_spent_seconds: number;
  start_date: string;
  due_date: string;
}

export const DEFAULT_JIRA_CONFIG: JiraConfig = {
  baseUrl: "https://liquiloans.atlassian.net",
  email: "",
  apiToken: "",
  defaultProjectKey: "WP",
};

export async function getJiraConfig(userId: string): Promise<JiraConfig> {
  const db = await getDb();
  const row = await db
    .prepare(
      "SELECT value FROM jira_settings WHERE user_id = ? AND key = 'config'"
    )
    .get<{ value: string }>(userId);
  if (!row) return DEFAULT_JIRA_CONFIG;
  try {
    return { ...DEFAULT_JIRA_CONFIG, ...JSON.parse(row.value) };
  } catch {
    return DEFAULT_JIRA_CONFIG;
  }
}

export async function saveJiraConfig(
  userId: string,
  partial: Partial<JiraConfig>
): Promise<JiraConfig> {
  const current = await getJiraConfig(userId);
  const next: JiraConfig = {
    baseUrl: (partial.baseUrl ?? current.baseUrl).trim().replace(/\/+$/, ""),
    email: (partial.email ?? current.email).trim(),
    apiToken:
      partial.apiToken && partial.apiToken.trim() !== ""
        ? partial.apiToken.trim()
        : current.apiToken,
    defaultProjectKey: (
      partial.defaultProjectKey ?? current.defaultProjectKey
    )
      .trim()
      .toUpperCase(),
    currentUserDisplayName:
      partial.currentUserDisplayName ?? current.currentUserDisplayName,
  };
  const db = await getDb();
  await db
    .prepare(
      `
    INSERT INTO jira_settings (user_id, key, value)
    VALUES (?, 'config', ?)
    ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value
  `
    )
    .run(userId, JSON.stringify(next));
  return next;
}

function getAuthHeaders(config: JiraConfig): HeadersInit {
  if (!config.email || !config.apiToken) {
    throw new Error("Jira email and API token are not configured.");
  }
  const token = Buffer.from(`${config.email}:${config.apiToken}`).toString(
    "base64"
  );
  return {
    Authorization: `Basic ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

function toAdf(text: string) {
  return {
    type: "doc",
    version: 1,
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text }],
      },
    ],
  };
}

export async function testJiraConnection(config: JiraConfig) {
  const res = await fetch(`${config.baseUrl}/rest/api/3/myself`, {
    headers: getAuthHeaders(config),
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Jira auth failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return res.json() as Promise<{
    accountId: string;
    displayName: string;
    emailAddress?: string;
  }>;
}

export async function syncJiraTickets(
  userId: string,
  config: JiraConfig,
  jql?: string
): Promise<JiraCachedTicket[]> {
  const query =
    jql && jql.trim()
      ? jql.trim()
      : "assignee = currentUser() ORDER BY updated DESC";

  const tickets: JiraCachedTicket[] = [];
  let nextPageToken: string | undefined;
  const maxPages = 10;

  for (let page = 0; page < maxPages; page++) {
    const bodyPayload: Record<string, unknown> = {
      jql: query,
      maxResults: 100,
      fields: [
        "summary",
        "status",
        "priority",
        "issuetype",
        "assignee",
        "updated",
        "timetracking",
        "duedate",
        "customfield_10015",
      ],
    };
    if (nextPageToken) bodyPayload.nextPageToken = nextPageToken;

    const res = await fetch(`${config.baseUrl}/rest/api/3/search/jql`, {
      method: "POST",
      headers: getAuthHeaders(config),
      body: JSON.stringify(bodyPayload),
      cache: "no-store",
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(
        `Jira search failed (${res.status}): ${text.slice(0, 250)}`
      );
    }

    const data = (await res.json()) as {
      nextPageToken?: string;
      isLast?: boolean;
      issues?: Array<{
        key: string;
        fields?: {
          summary?: string;
          status?: { name?: string };
          priority?: { name?: string };
          issuetype?: { name?: string };
          assignee?: { displayName?: string } | null;
          updated?: string;
          duedate?: string | null;
          customfield_10015?: string | null;
          timetracking?: {
            originalEstimate?: string;
            timeSpent?: string;
            originalEstimateSeconds?: number;
            timeSpentSeconds?: number;
          };
        };
      }>;
    };

    for (const issue of data.issues ?? []) {
      tickets.push({
        ticket_key: issue.key,
        summary: issue.fields?.summary ?? "",
        status: issue.fields?.status?.name ?? "",
        priority: issue.fields?.priority?.name ?? "",
        issue_type: issue.fields?.issuetype?.name ?? "",
        assignee: issue.fields?.assignee?.displayName ?? "",
        updated_at: issue.fields?.updated ?? new Date().toISOString(),
        url: `${config.baseUrl}/browse/${issue.key}`,
        original_estimate: issue.fields?.timetracking?.originalEstimate ?? "",
        time_spent: issue.fields?.timetracking?.timeSpent ?? "",
        original_estimate_seconds:
          issue.fields?.timetracking?.originalEstimateSeconds ?? 0,
        time_spent_seconds:
          issue.fields?.timetracking?.timeSpentSeconds ?? 0,
        start_date: issue.fields?.customfield_10015 ?? "",
        due_date: issue.fields?.duedate ?? "",
      });
    }

    if (data.isLast || !data.nextPageToken) break;
    nextPageToken = data.nextPageToken;
  }

  const db = await getDb();
  const upsertSql = `
    INSERT INTO jira_tickets_cache
      (user_id, ticket_key, summary, status, priority, issue_type, assignee, updated_at, url, original_estimate, time_spent, original_estimate_seconds, time_spent_seconds, start_date, due_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, ticket_key) DO UPDATE SET
      summary = excluded.summary,
      status = excluded.status,
      priority = excluded.priority,
      issue_type = excluded.issue_type,
      assignee = excluded.assignee,
      updated_at = excluded.updated_at,
      url = excluded.url,
      original_estimate = excluded.original_estimate,
      time_spent = excluded.time_spent,
      original_estimate_seconds = excluded.original_estimate_seconds,
      time_spent_seconds = excluded.time_spent_seconds,
      start_date = excluded.start_date,
      due_date = excluded.due_date
  `;
  await db.batch(
    tickets.map((t) => ({
      sql: upsertSql,
      args: [
        userId,
        t.ticket_key,
        t.summary,
        t.status,
        t.priority,
        t.issue_type,
        t.assignee,
        t.updated_at,
        t.url,
        t.original_estimate,
        t.time_spent,
        t.original_estimate_seconds,
        t.time_spent_seconds,
        t.start_date,
        t.due_date,
      ],
    }))
  );

  return tickets;
}

export async function getCachedJiraTickets(
  userId: string
): Promise<JiraCachedTicket[]> {
  const db = await getDb();
  return db
    .prepare(
      "SELECT ticket_key, summary, status, priority, issue_type, assignee, updated_at, url, original_estimate, time_spent, original_estimate_seconds, time_spent_seconds, start_date, due_date FROM jira_tickets_cache WHERE user_id = ? ORDER BY updated_at DESC"
    )
    .all<JiraCachedTicket>(userId);
}

export async function addJiraWorklog(params: {
  config: JiraConfig;
  ticketKey: string;
  minutes: number;
  comment: string;
  startedDate?: string;
}) {
  const seconds = Math.max(60, Math.round(params.minutes * 60));
  const started = params.startedDate
    ? `${params.startedDate}T09:30:00.000+0530`
    : undefined;
  const payload: Record<string, unknown> = {
    timeSpentSeconds: seconds,
  };
  if (params.comment.trim()) {
    payload.comment = toAdf(params.comment.trim());
  }
  if (started) {
    payload.started = started;
  }

  const res = await fetch(
    `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
      params.ticketKey
    )}/worklog`,
    {
      method: "POST",
      headers: getAuthHeaders(params.config),
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Jira worklog failed (${res.status}): ${text.slice(0, 200)}`
    );
  }
  return res.json();
}

export async function updateJiraWorklog(params: {
  config: JiraConfig;
  ticketKey: string;
  worklogId: string;
  minutes: number;
  comment: string;
  startedDate?: string;
}) {
  const seconds = Math.max(60, Math.round(params.minutes * 60));
  const started = params.startedDate
    ? `${params.startedDate}T09:30:00.000+0530`
    : undefined;
  const payload: Record<string, unknown> = {
    timeSpentSeconds: seconds,
  };
  if (params.comment.trim()) {
    payload.comment = toAdf(params.comment.trim());
  }
  if (started) {
    payload.started = started;
  }

  const res = await fetch(
    `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
      params.ticketKey
    )}/worklog/${encodeURIComponent(params.worklogId)}`,
    {
      method: "PUT",
      headers: getAuthHeaders(params.config),
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Jira worklog update failed (${res.status}): ${text.slice(0, 200)}`
    );
  }
  return res.json();
}

export async function getIssueMyWorklogs(params: {
  config: JiraConfig;
  ticketKey: string;
  accountId: string;
}): Promise<Array<{ id: string; date: string; minutes: number }>> {
  const res = await fetch(
    `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
      params.ticketKey
    )}/worklog?maxResults=100`,
    {
      headers: getAuthHeaders(params.config),
      cache: "no-store",
    }
  );
  if (!res.ok) return [];
  const json = (await res.json()) as {
    worklogs?: Array<{
      id: string;
      author?: { accountId?: string };
      started?: string;
      timeSpentSeconds?: number;
    }>;
  };
  return (json.worklogs ?? [])
    .filter((wl) => wl.author?.accountId === params.accountId)
    .map((wl) => ({
      id: String(wl.id),
      date: (wl.started ?? "").slice(0, 10),
      minutes: Math.round((wl.timeSpentSeconds ?? 0) / 60),
    }));
}

export interface JiraCachedWorklog {
  worklog_id: string;
  ticket_key: string;
  date: string;
  minutes: number;
  author_account_id: string;
  comment: string;
  updated_at: string;
}

export async function syncMyJiraWorklogs(params: {
  userId: string;
  config: JiraConfig;
  startDate: string;
  endDate: string;
}): Promise<JiraCachedWorklog[]> {
  const me = await testJiraConnection(params.config);
  const jql = `worklogAuthor = currentUser() AND worklogDate >= "${params.startDate}" AND worklogDate <= "${params.endDate}"`;

  const searchRes = await fetch(`${params.config.baseUrl}/rest/api/3/search/jql`, {
    method: "POST",
    headers: getAuthHeaders(params.config),
    body: JSON.stringify({
      jql,
      maxResults: 50,
      fields: ["summary", "status", "priority", "issuetype", "assignee", "updated"],
    }),
    cache: "no-store",
  });

  if (!searchRes.ok) {
    const text = await searchRes.text();
    throw new Error(
      `Jira worklog search failed (${searchRes.status}): ${text.slice(0, 200)}`
    );
  }

  const searchData = (await searchRes.json()) as {
    issues?: Array<{
      key: string;
      fields?: {
        summary?: string;
        status?: { name?: string };
        priority?: { name?: string };
        issuetype?: { name?: string };
        assignee?: { displayName?: string } | null;
        updated?: string;
      };
    }>;
  };

  const issues = searchData.issues ?? [];
  const db = await getDb();

  // Upsert issue summaries into jira_tickets_cache so Timesheet has titles
  const ticketSql = `
    INSERT INTO jira_tickets_cache
      (user_id, ticket_key, summary, status, priority, issue_type, assignee, updated_at, url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, ticket_key) DO UPDATE SET
      summary = excluded.summary,
      status = excluded.status,
      updated_at = excluded.updated_at
  `;
  await db.batch(
    issues.map((issue) => ({
      sql: ticketSql,
      args: [
        params.userId,
        issue.key,
        issue.fields?.summary ?? "",
        issue.fields?.status?.name ?? "",
        issue.fields?.priority?.name ?? "",
        issue.fields?.issuetype?.name ?? "",
        issue.fields?.assignee?.displayName ?? "",
        issue.fields?.updated ?? new Date().toISOString(),
        `${params.config.baseUrl}/browse/${issue.key}`,
      ],
    }))
  );

  const collected: JiraCachedWorklog[] = [];

  for (const issue of issues) {
    const wlRes = await fetch(
      `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
        issue.key
      )}/worklog?maxResults=100`,
      {
        headers: getAuthHeaders(params.config),
        cache: "no-store",
      }
    );
    if (!wlRes.ok) continue;
    const wlJson = (await wlRes.json()) as {
      worklogs?: Array<{
        id: string;
        author?: { accountId?: string };
        started?: string;
        timeSpentSeconds?: number;
        updated?: string;
      }>;
    };

    for (const wl of wlJson.worklogs ?? []) {
      if (wl.author?.accountId !== me.accountId) continue;
      const dateStr = (wl.started ?? "").slice(0, 10);
      if (dateStr < params.startDate || dateStr > params.endDate) continue;
      collected.push({
        worklog_id: String(wl.id),
        ticket_key: issue.key,
        date: dateStr,
        minutes: Math.round((wl.timeSpentSeconds ?? 0) / 60),
        author_account_id: me.accountId,
        comment: "",
        updated_at: wl.updated ?? new Date().toISOString(),
      });
    }
  }

  const insSql = `
    INSERT INTO jira_worklogs_cache
      (user_id, worklog_id, ticket_key, date, minutes, author_account_id, comment, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `;
  await db.batch([
    {
      sql: "DELETE FROM jira_worklogs_cache WHERE user_id = ? AND date >= ? AND date <= ?",
      args: [params.userId, params.startDate, params.endDate],
    },
    ...collected.map((c) => ({
      sql: insSql,
      args: [
        params.userId,
        c.worklog_id,
        c.ticket_key,
        c.date,
        c.minutes,
        c.author_account_id,
        c.comment,
        c.updated_at,
      ],
    })),
  ]);

  return collected;
}

export async function getCachedJiraWorklogs(
  userId: string,
  startDate?: string,
  endDate?: string
): Promise<JiraCachedWorklog[]> {
  const db = await getDb();
  if (startDate && endDate) {
    return db
      .prepare(
        "SELECT worklog_id, ticket_key, date, minutes, author_account_id, comment, updated_at FROM jira_worklogs_cache WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date DESC"
      )
      .all<JiraCachedWorklog>(userId, startDate, endDate);
  }
  return db
    .prepare(
      "SELECT worklog_id, ticket_key, date, minutes, author_account_id, comment, updated_at FROM jira_worklogs_cache WHERE user_id = ? ORDER BY date DESC"
    )
    .all<JiraCachedWorklog>(userId);
}

export async function addJiraComment(params: {
  config: JiraConfig;
  ticketKey: string;
  comment: string;
}) {
  const res = await fetch(
    `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
      params.ticketKey
    )}/comment`,
    {
      method: "POST",
      headers: getAuthHeaders(params.config),
      body: JSON.stringify({ body: toAdf(params.comment.trim()) }),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Jira comment failed (${res.status}): ${text.slice(0, 200)}`
    );
  }
  return res.json();
}

export async function getJiraTransitions(params: {
  config: JiraConfig;
  ticketKey: string;
}): Promise<Array<{ id: string; name: string; toStatus: string }>> {
  const res = await fetch(
    `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
      params.ticketKey
    )}/transitions`,
    {
      headers: getAuthHeaders(params.config),
      cache: "no-store",
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Failed to fetch transitions (${res.status}): ${text.slice(0, 200)}`
    );
  }
  const data = (await res.json()) as {
    transitions?: Array<{
      id: string;
      name: string;
      to?: { name?: string };
    }>;
  };
  return (data.transitions ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    toStatus: t.to?.name ?? t.name,
  }));
}

export async function transitionJiraTicket(params: {
  userId: string;
  config: JiraConfig;
  ticketKey: string;
  transitionId: string;
  newStatusName?: string;
}) {
  const res = await fetch(
    `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
      params.ticketKey
    )}/transitions`,
    {
      method: "POST",
      headers: getAuthHeaders(params.config),
      body: JSON.stringify({ transition: { id: params.transitionId } }),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Jira transition failed (${res.status}): ${text.slice(0, 200)}`
    );
  }
  if (params.newStatusName) {
    const db = await getDb();
    await db
      .prepare(
        "UPDATE jira_tickets_cache SET status = ?, updated_at = ? WHERE user_id = ? AND ticket_key = ?"
      )
      .run(
        params.newStatusName,
        new Date().toISOString(),
        params.userId,
        params.ticketKey
      );
  }
  return { ok: true };
}

interface AdfNode {
  type?: string;
  text?: string;
  content?: AdfNode[];
}

export function adfToPlainText(node: unknown): string {
  if (!node || typeof node !== "object") {
    return typeof node === "string" ? node : "";
  }
  const n = node as AdfNode;
  if (n.type === "text") return n.text ?? "";
  if (n.type === "hardBreak") return "\n";
  if (!Array.isArray(n.content)) return "";
  const parts = n.content.map((child) => adfToPlainText(child));
  if (
    n.type === "paragraph" ||
    n.type === "heading" ||
    n.type === "listItem" ||
    n.type === "blockquote"
  ) {
    return parts.join("") + "\n";
  }
  return parts.join("");
}

export interface JiraIssueDetails {
  key: string;
  url: string;
  summary: string;
  description: string;
  status: string;
  priority: string;
  issueType: string;
  assigneeAccountId: string;
  assigneeName: string;
  reporterName: string;
  labels: string[];
  originalEstimate: string;
  timeSpent: string;
  remainingEstimate: string;
  startDate: string;
  dueDate: string;
  created: string;
  updated: string;
  transitions: Array<{ id: string; name: string; toStatus: string }>;
  priorities: Array<{ id: string; name: string }>;
  assignableUsers: Array<{ accountId: string; displayName: string }>;
  comments: Array<{
    id: string;
    author: string;
    created: string;
    body: string;
  }>;
  worklogs: Array<{
    id: string;
    author: string;
    started: string;
    timeSpent: string;
    minutes: number;
    comment: string;
  }>;
}

export async function getJiraIssueDetails(params: {
  userId: string;
  config: JiraConfig;
  ticketKey: string;
}): Promise<JiraIssueDetails> {
  const headers = getAuthHeaders(params.config);
  const encodedKey = encodeURIComponent(params.ticketKey);

  const [issueRes, prioritiesRes, usersRes] = await Promise.all([
    fetch(
      `${params.config.baseUrl}/rest/api/3/issue/${encodedKey}?expand=transitions`,
      { headers, cache: "no-store" }
    ),
    fetch(`${params.config.baseUrl}/rest/api/3/priority`, {
      headers,
      cache: "no-store",
    }),
    fetch(
      `${params.config.baseUrl}/rest/api/3/user/assignable/search?issueKey=${encodedKey}&maxResults=50`,
      { headers, cache: "no-store" }
    ),
  ]);

  if (!issueRes.ok) {
    const text = await issueRes.text();
    throw new Error(
      `Failed to fetch ${params.ticketKey} (${issueRes.status}): ${text.slice(0, 200)}`
    );
  }

  const issue = (await issueRes.json()) as {
    key: string;
    transitions?: Array<{
      id: string;
      name: string;
      to?: { name?: string };
    }>;
    fields?: {
      summary?: string;
      description?: unknown;
      status?: { name?: string };
      priority?: { name?: string } | null;
      issuetype?: { name?: string };
      assignee?: { accountId?: string; displayName?: string } | null;
      reporter?: { displayName?: string } | null;
      labels?: string[];
      timetracking?: {
        originalEstimate?: string;
        timeSpent?: string;
        remainingEstimate?: string;
        originalEstimateSeconds?: number;
        timeSpentSeconds?: number;
      };
      duedate?: string | null;
      customfield_10015?: string | null;
      created?: string;
      updated?: string;
      comment?: {
        comments?: Array<{
          id: string;
          author?: { displayName?: string };
          created?: string;
          body?: unknown;
        }>;
      };
      worklog?: {
        worklogs?: Array<{
          id: string;
          author?: { displayName?: string };
          started?: string;
          timeSpent?: string;
          timeSpentSeconds?: number;
          comment?: unknown;
        }>;
      };
    };
  };

  const prioritiesJson = prioritiesRes.ok
    ? ((await prioritiesRes.json()) as Array<{ id: string; name: string }>)
    : [];
  const usersJson = usersRes.ok
    ? ((await usersRes.json()) as Array<{
        accountId: string;
        displayName: string;
      }>)
    : [];

  const fields = issue.fields ?? {};
  const url = `${params.config.baseUrl}/browse/${issue.key}`;

  // Refresh local cache row
  const db = await getDb();
  await db
    .prepare(
      `
    INSERT INTO jira_tickets_cache
      (user_id, ticket_key, summary, status, priority, issue_type, assignee, updated_at, url, original_estimate, time_spent, original_estimate_seconds, time_spent_seconds, start_date, due_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, ticket_key) DO UPDATE SET
      summary = excluded.summary,
      status = excluded.status,
      priority = excluded.priority,
      issue_type = excluded.issue_type,
      assignee = excluded.assignee,
      updated_at = excluded.updated_at,
      url = excluded.url,
      original_estimate = excluded.original_estimate,
      time_spent = excluded.time_spent,
      original_estimate_seconds = excluded.original_estimate_seconds,
      time_spent_seconds = excluded.time_spent_seconds,
      start_date = excluded.start_date,
      due_date = excluded.due_date
  `
    )
    .run(
      params.userId,
      issue.key,
      fields.summary ?? "",
      fields.status?.name ?? "",
      fields.priority?.name ?? "",
      fields.issuetype?.name ?? "",
      fields.assignee?.displayName ?? "",
      fields.updated ?? new Date().toISOString(),
      url,
      fields.timetracking?.originalEstimate ?? "",
      fields.timetracking?.timeSpent ?? "",
      fields.timetracking?.originalEstimateSeconds ?? 0,
      fields.timetracking?.timeSpentSeconds ?? 0,
      fields.customfield_10015 ?? "",
      fields.duedate ?? ""
    );

  return {
    key: issue.key,
    url,
    summary: fields.summary ?? "",
    description: adfToPlainText(fields.description).trim(),
    status: fields.status?.name ?? "",
    priority: fields.priority?.name ?? "",
    issueType: fields.issuetype?.name ?? "",
    assigneeAccountId: fields.assignee?.accountId ?? "",
    assigneeName: fields.assignee?.displayName ?? "",
    reporterName: fields.reporter?.displayName ?? "",
    labels: fields.labels ?? [],
    originalEstimate: fields.timetracking?.originalEstimate ?? "",
    timeSpent: fields.timetracking?.timeSpent ?? "",
    remainingEstimate: fields.timetracking?.remainingEstimate ?? "",
    startDate: fields.customfield_10015 ?? "",
    dueDate: fields.duedate ?? "",
    created: fields.created ?? "",
    updated: fields.updated ?? "",
    transitions: (issue.transitions ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      toStatus: t.to?.name ?? t.name,
    })),
    priorities: prioritiesJson.map((p) => ({ id: p.id, name: p.name })),
    assignableUsers: usersJson.map((u) => ({
      accountId: u.accountId,
      displayName: u.displayName,
    })),
    comments: (fields.comment?.comments ?? [])
      .map((c) => ({
        id: String(c.id),
        author: c.author?.displayName ?? "Unknown",
        created: c.created ?? "",
        body: adfToPlainText(c.body).trim(),
      }))
      .reverse(),
    worklogs: (fields.worklog?.worklogs ?? [])
      .map((w) => ({
        id: String(w.id),
        author: w.author?.displayName ?? "Unknown",
        started: w.started ?? "",
        timeSpent: w.timeSpent ?? "",
        minutes: Math.round((w.timeSpentSeconds ?? 0) / 60),
        comment: adfToPlainText(w.comment).trim(),
      }))
      .reverse(),
  };
}

export async function updateJiraIssue(params: {
  userId: string;
  config: JiraConfig;
  ticketKey: string;
  summary?: string;
  description?: string;
  priorityName?: string;
  assigneeAccountId?: string | null;
  labels?: string[];
  originalEstimate?: string;
  startDate?: string | null;
  dueDate?: string | null;
  transitionId?: string;
  newStatusName?: string;
}) {
  const fields: Record<string, unknown> = {};
  if (params.summary !== undefined) fields.summary = params.summary;
  if (params.description !== undefined) {
    fields.description = params.description.trim()
      ? toAdf(params.description)
      : null;
  }
  if (params.priorityName !== undefined && params.priorityName !== "") {
    fields.priority = { name: params.priorityName };
  }
  if (params.assigneeAccountId !== undefined) {
    fields.assignee = params.assigneeAccountId
      ? { accountId: params.assigneeAccountId }
      : null;
  }
  if (params.labels !== undefined) {
    fields.labels = params.labels;
  }
  if (params.originalEstimate !== undefined && params.originalEstimate !== "") {
    fields.timetracking = { originalEstimate: params.originalEstimate };
  }
  if (params.startDate !== undefined) {
    fields.customfield_10015 = params.startDate || null;
  }
  if (params.dueDate !== undefined) {
    fields.duedate = params.dueDate || null;
  }

  if (Object.keys(fields).length > 0) {
    const res = await fetch(
      `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
        params.ticketKey
      )}`,
      {
        method: "PUT",
        headers: getAuthHeaders(params.config),
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(
        `Failed to update ${params.ticketKey} (${res.status}): ${text.slice(0, 220)}`
      );
    }
  }

  if (params.transitionId) {
    await transitionJiraTicket({
      userId: params.userId,
      config: params.config,
      ticketKey: params.ticketKey,
      transitionId: params.transitionId,
      newStatusName: params.newStatusName,
    });
  }

  return getJiraIssueDetails({
    userId: params.userId,
    config: params.config,
    ticketKey: params.ticketKey,
  });
}

function sanitizeCustomFieldValue(val: unknown): unknown {
  if (val === null || val === undefined) return undefined;
  if (Array.isArray(val)) {
    const cleaned = val
      .map((item) => sanitizeCustomFieldValue(item))
      .filter((x) => x !== undefined);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj.id === "string" && obj.id) return { id: obj.id };
    if (typeof obj.value === "string" && obj.value) return { value: obj.value };
    if (typeof obj.accountId === "string" && obj.accountId) {
      return { accountId: obj.accountId };
    }
    if (typeof obj.key === "string" && obj.key) return { key: obj.key };
    return val;
  }
  return val;
}

interface CreateFieldMeta {
  fieldId: string;
  required: boolean;
  custom: string;
  defaultValue?: unknown;
  allowedValues?: unknown[];
}

async function getCreateScreenFieldsMeta(params: {
  config: JiraConfig;
  projectKey: string;
  issueTypeName: string;
}): Promise<Map<string, CreateFieldMeta>> {
  const headers = getAuthHeaders(params.config);
  const typesRes = await fetch(
    `${params.config.baseUrl}/rest/api/3/issue/createmeta/${encodeURIComponent(
      params.projectKey
    )}/issuetypes`,
    { headers, cache: "no-store" }
  );
  if (!typesRes.ok) return new Map();
  const typesJson = (await typesRes.json()) as {
    issueTypes?: Array<{ id: string; name: string }>;
    values?: Array<{ id: string; name: string }>;
  };
  const allTypes = typesJson.issueTypes ?? typesJson.values ?? [];
  const matched =
    allTypes.find(
      (t) => t.name.toLowerCase() === params.issueTypeName.toLowerCase()
    ) ?? allTypes[0];
  if (!matched) return new Map();

  const metaMap = new Map<string, CreateFieldMeta>();
  let startAt = 0;
  for (let page = 0; page < 10; page++) {
    const fieldsRes = await fetch(
      `${params.config.baseUrl}/rest/api/3/issue/createmeta/${encodeURIComponent(
        params.projectKey
      )}/issuetypes/${encodeURIComponent(matched.id)}?startAt=${startAt}&maxResults=50`,
      { headers, cache: "no-store" }
    );
    if (!fieldsRes.ok) break;
    const fieldsJson = (await fieldsRes.json()) as {
      isLast?: boolean;
      fields?: Array<{
        fieldId?: string;
        key?: string;
        required?: boolean;
        hasDefaultValue?: boolean;
        defaultValue?: unknown;
        allowedValues?: unknown[];
        schema?: { custom?: string };
      }>;
      values?: Array<{
        fieldId?: string;
        key?: string;
        required?: boolean;
        hasDefaultValue?: boolean;
        defaultValue?: unknown;
        allowedValues?: unknown[];
        schema?: { custom?: string };
      }>;
    };
    const list = fieldsJson.fields ?? fieldsJson.values ?? [];
    for (const f of list) {
      const fid = f.fieldId || f.key || "";
      const custom = (f.schema?.custom ?? "").toLowerCase();
      if (
        custom.includes("gh-sprint") ||
        custom.includes("gh-lexo-rank") ||
        custom.includes("devsummary")
      ) {
        continue;
      }
      if (fid.startsWith("customfield_")) {
        metaMap.set(fid, {
          fieldId: fid,
          required: Boolean(f.required),
          custom,
          defaultValue: f.hasDefaultValue ? f.defaultValue : undefined,
          allowedValues: f.allowedValues,
        });
      }
    }
    if (fieldsJson.isLast || list.length === 0) break;
    startAt += list.length;
  }
  return metaMap;
}

export async function createJiraIssue(params: {
  userId: string;
  config: JiraConfig;
  projectKey?: string;
  summary: string;
  issueType: string;
  assigneeAccountId?: string;
  assigneeDisplayName?: string;
  originalEstimate?: string;
  templateKey?: string;
}): Promise<{ key: string; id: string; url: string }> {
  const projectKey = (
    params.projectKey ||
    params.config.defaultProjectKey ||
    "WP"
  )
    .trim()
    .toUpperCase();
  const issueTypeName = params.issueType.trim() || "Task";

  const fields: Record<string, unknown> = {
    project: { key: projectKey },
    summary: params.summary.trim(),
    issuetype: { name: issueTypeName },
    description: toAdf(params.summary.trim()),
  };
  if (params.assigneeAccountId) {
    fields.assignee = { accountId: params.assigneeAccountId };
  }
  const est = (params.originalEstimate ?? "").trim();
  if (est && est !== "0" && est !== "0m" && est !== "0h") {
    fields.timetracking = { originalEstimate: est };
  }

  try {
    const [metaMap, tplRes] = await Promise.all([
      getCreateScreenFieldsMeta({
        config: params.config,
        projectKey,
        issueTypeName,
      }),
      params.templateKey
        ? fetch(
            `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
              params.templateKey
            )}`,
            { headers: getAuthHeaders(params.config), cache: "no-store" }
          )
        : Promise.resolve(null),
    ]);

    if (tplRes && tplRes.ok) {
      const tplJson = (await tplRes.json()) as {
        fields?: Record<string, unknown>;
      };
      const tplFields = tplJson.fields ?? {};
      if (tplFields.description) {
        fields.description = tplFields.description;
      }
      for (const [k, v] of Object.entries(tplFields)) {
        if (!k.startsWith("customfield_")) continue;
        if (metaMap.size > 0 && !metaMap.has(k)) continue;
        const cleaned = sanitizeCustomFieldValue(v);
        if (cleaned !== undefined) {
          fields[k] = cleaned;
        }
      }
    }

    // Fallback: populate any still-missing required custom fields from createmeta defaults / allowedValues
    for (const [fid, meta] of metaMap.entries()) {
      if (!meta.required || fields[fid] !== undefined) continue;
      const fallbackRaw =
        meta.defaultValue ??
        (Array.isArray(meta.allowedValues) && meta.allowedValues.length > 0
          ? meta.allowedValues[0]
          : undefined);
      const cleaned = sanitizeCustomFieldValue(fallbackRaw);
      if (cleaned !== undefined) {
        fields[fid] = cleaned;
      }
    }
  } catch {
    // Proceed with base fields if metadata lookup fails
  }

  const res = await fetch(`${params.config.baseUrl}/rest/api/3/issue`, {
    method: "POST",
    headers: getAuthHeaders(params.config),
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Failed to create "${params.summary}" (${res.status}): ${text.slice(0, 220)}`
    );
  }

  const created = (await res.json()) as { id: string; key: string };
  const url = `${params.config.baseUrl}/browse/${created.key}`;
  const now = new Date().toISOString();

  const db = await getDb();
  await db
    .prepare(
      `
    INSERT INTO jira_tickets_cache
      (user_id, ticket_key, summary, status, priority, issue_type, assignee, updated_at, url)
    VALUES (?, ?, 'To Do', 'Medium', ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, ticket_key) DO UPDATE SET
      summary = excluded.summary,
      issue_type = excluded.issue_type,
      assignee = excluded.assignee,
      updated_at = excluded.updated_at,
      url = excluded.url
  `
    )
    .run(
      params.userId,
      created.key,
      params.summary.trim(),
      params.issueType.trim() || "Task",
      params.assigneeDisplayName || "",
      now,
      url
    );

  return { key: created.key, id: created.id, url };
}

export async function deleteJiraWorklog(params: {
  userId: string;
  config: JiraConfig;
  ticketKey: string;
  worklogId: string;
}) {
  const res = await fetch(
    `${params.config.baseUrl}/rest/api/3/issue/${encodeURIComponent(
      params.ticketKey
    )}/worklog/${encodeURIComponent(params.worklogId)}`,
    {
      method: "DELETE",
      headers: getAuthHeaders(params.config),
    }
  );
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(
      `Failed to delete Jira worklog ${params.worklogId} on ${params.ticketKey} (${res.status}): ${text.slice(0, 200)}`
    );
  }
  const db = await getDb();
  await db
    .prepare(
      "DELETE FROM jira_worklogs_cache WHERE user_id = ? AND worklog_id = ?"
    )
    .run(params.userId, params.worklogId);
  return { ok: true };
}
