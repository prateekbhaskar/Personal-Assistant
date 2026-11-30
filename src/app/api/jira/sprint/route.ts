import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  addJiraWorklog,
  createJiraIssue,
  getCachedJiraTickets,
  getJiraConfig,
  getJiraTransitions,
  testJiraConnection,
  transitionJiraTicket,
} from "@/lib/jira";
import { extractTicketKey } from "@/lib/worklogs";

function isTerminalStatus(status: string): boolean {
  const s = status.trim().toLowerCase();
  return (
    /\b(done|closed|complete|completed|duplicate|resolved|released|live|prod|deployed|cancel|cancelled|canceled|reject|rejected|wontfix|archived|obsolete)\b/.test(
      s
    ) || /won't\s*fix/.test(s)
  );
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const sprint = (searchParams.get("sprint") || "").trim();
    if (!sprint) {
      return NextResponse.json(
        { error: "sprint query param is required" },
        { status: 400 }
      );
    }

    const cfg = await getJiraConfig(user.userId);
    const configured = Boolean(cfg.email && cfg.apiToken);
    const allCached = await getCachedJiraTickets(user.userId);
    const tagPattern = new RegExp(`\\[${sprint.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]`, "i");

    const matching = allCached.filter(
      (t) => tagPattern.test(t.summary) || t.summary.includes(`[${sprint}]`)
    );

    const db = await getDb();
    const allWorklogs = await db
      .prepare(
        "SELECT id, date, minutes, link, remarks, jira_worklog_id FROM worklog_entries WHERE user_id = ? AND link != ''"
      )
      .all<{
        id: number;
        date: string;
        minutes: number;
        link: string;
        remarks: string;
        jira_worklog_id: string | null;
      }>(user.userId);

    const jiraCachedWorklogs = await db
      .prepare(
        "SELECT ticket_key, minutes FROM jira_worklogs_cache WHERE user_id = ?"
      )
      .all<{ ticket_key: string; minutes: number }>(user.userId);

    const pendingByKey = new Map<
      string,
      Array<{ id: number; date: string; minutes: number; remarks: string }>
    >();
    const localTotalByKey = new Map<string, number>();

    for (const wl of allWorklogs) {
      const key = extractTicketKey(wl.link);
      if (!key) continue;
      localTotalByKey.set(key, (localTotalByKey.get(key) ?? 0) + wl.minutes);
      if (!wl.jira_worklog_id && wl.minutes > 0) {
        const list = pendingByKey.get(key) ?? [];
        list.push({
          id: wl.id,
          date: wl.date,
          minutes: wl.minutes,
          remarks: wl.remarks,
        });
        pendingByKey.set(key, list);
      }
    }

    const jiraTotalByKey = new Map<string, number>();
    for (const jw of jiraCachedWorklogs) {
      jiraTotalByKey.set(
        jw.ticket_key,
        (jiraTotalByKey.get(jw.ticket_key) ?? 0) + jw.minutes
      );
    }

    const results = await Promise.all(
      matching.map(async (t) => {
        const pending = pendingByKey.get(t.ticket_key) ?? [];
        const pendingMinutes = pending.reduce((s, p) => s + p.minutes, 0);
        const closed = isTerminalStatus(t.status);
        let transitions: Array<{ id: string; name: string; toStatus: string }> = [];
        if (configured && !closed) {
          try {
            transitions = await getJiraTransitions({
              config: cfg,
              ticketKey: t.ticket_key,
            });
          } catch {
            transitions = [];
          }
        }
        return {
          ...t,
          isClosed: closed,
          pendingWorklogs: pending,
          pendingMinutes,
          localTotalMinutes: localTotalByKey.get(t.ticket_key) ?? 0,
          jiraTotalMinutes: jiraTotalByKey.get(t.ticket_key) ?? 0,
          transitions,
        };
      })
    );

    return NextResponse.json({
      configured,
      sprint,
      tickets: results,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load sprint tickets";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const cfg = await getJiraConfig(user.userId);
    if (!cfg.email || !cfg.apiToken) {
      return NextResponse.json(
        { error: "Jira is not connected yet. Configure it in the Jira tab." },
        { status: 400 }
      );
    }
    const db = await getDb();
    const now = new Date().toISOString();

    if (body.mode === "close_tickets") {
      const items = Array.isArray(body.items)
        ? (body.items as Array<{
            ticketKey: string;
            transitionId: string;
            newStatusName: string;
          }>)
        : [];
      const pushPendingFirst = Boolean(body.pushPendingFirst);
      if (items.length === 0) {
        return NextResponse.json(
          { error: "No tickets selected to close" },
          { status: 400 }
        );
      }

      const allWorklogs = await db
        .prepare(
          "SELECT id, date, minutes, link, remarks, jira_worklog_id FROM worklog_entries WHERE user_id = ? AND link != '' AND jira_worklog_id IS NULL AND minutes > 0"
        )
        .all<{
          id: number;
          date: string;
          minutes: number;
          link: string;
          remarks: string;
        }>(user.userId);

      const updateWlStmt = db.prepare(
        "UPDATE worklog_entries SET jira_worklog_id = ?, jira_synced_at = ?, updated_at = ? WHERE user_id = ? AND id = ?"
      );

      const closedKeys: string[] = [];
      let pushedCount = 0;
      const errors: string[] = [];

      for (const item of items) {
        const pendingForTicket = allWorklogs.filter(
          (w) => extractTicketKey(w.link) === item.ticketKey
        );

        if (pendingForTicket.length > 0 && !pushPendingFirst) {
          errors.push(
            `${item.ticketKey}: has ${pendingForTicket.length} unpushed local worklog(s). Push them first.`
          );
          continue;
        }

        try {
          if (pendingForTicket.length > 0 && pushPendingFirst) {
            for (const pw of pendingForTicket) {
              const wl = (await addJiraWorklog({
                config: cfg,
                ticketKey: item.ticketKey,
                minutes: pw.minutes,
                comment: pw.remarks || item.ticketKey,
                startedDate: pw.date,
              })) as { id?: string | number };
              await updateWlStmt.run(
                wl?.id ? String(wl.id) : "synced",
                now,
                now,
                user.userId,
                pw.id
              );
              pushedCount++;
            }
          }

          await transitionJiraTicket({
            userId: user.userId,
            config: cfg,
            ticketKey: item.ticketKey,
            transitionId: item.transitionId,
            newStatusName: item.newStatusName,
          });
          closedKeys.push(item.ticketKey);
        } catch (err) {
          errors.push(
            `${item.ticketKey}: ${
              err instanceof Error ? err.message : "Failed"
            }`
          );
        }
      }

      return NextResponse.json({
        ok: errors.length === 0,
        closedKeys,
        pushedCount,
        errors,
      });
    }

    if (body.mode === "create_sprint_tickets") {
      const tickets = Array.isArray(body.tickets)
        ? (body.tickets as Array<{
            summary: string;
            issueType: string;
            originalEstimate: string;
            templateKey?: string;
          }>)
        : [];
      if (tickets.length === 0) {
        return NextResponse.json(
          { error: "No tickets to create" },
          { status: 400 }
        );
      }

      const me = await testJiraConnection(cfg);
      const created: Array<{ key: string; url: string; summary: string }> = [];
      const errors: string[] = [];

      for (const t of tickets) {
        if (!t.summary?.trim()) continue;
        try {
          const res = await createJiraIssue({
            userId: user.userId,
            config: cfg,
            projectKey: body.projectKey || cfg.defaultProjectKey,
            summary: t.summary.trim(),
            issueType: t.issueType || "Task",
            assigneeAccountId: me.accountId,
            assigneeDisplayName: me.displayName,
            originalEstimate: t.originalEstimate || "",
            templateKey: t.templateKey,
          });
          created.push({ key: res.key, url: res.url, summary: t.summary.trim() });
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Failed to create ${t.summary}`
          );
        }
      }

      return NextResponse.json({
        ok: errors.length === 0,
        created,
        errors,
      });
    }

    return NextResponse.json({ error: "Unknown mode" }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Sprint action failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
