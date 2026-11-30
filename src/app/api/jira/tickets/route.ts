import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  addJiraComment,
  addJiraWorklog,
  getCachedJiraTickets,
  getJiraConfig,
  getJiraTransitions,
  saveJiraConfig,
  syncJiraTickets,
  testJiraConnection,
  transitionJiraTicket,
} from "@/lib/jira";
import { parseDurationToMinutes } from "@/lib/worklogs";

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const transitionsFor = searchParams.get("transitionsFor");
    const cfg = await getJiraConfig(user.userId);

    if (transitionsFor) {
      const transitions = await getJiraTransitions({
        config: cfg,
        ticketKey: transitionsFor,
      });
      return NextResponse.json({ transitions });
    }

    const shouldSync = searchParams.get("sync") === "true";
    const jql = searchParams.get("jql") ?? undefined;
    const liveQuery = (searchParams.get("q") ?? "").trim();

    let syncedCount: number | null = null;
    if (shouldSync) {
      const synced = await syncJiraTickets(user.userId, cfg, jql);
      syncedCount = synced.length;
    } else if (liveQuery && cfg.email && cfg.apiToken) {
      const proj = cfg.defaultProjectKey || "WP";
      const safeQ = liveQuery.replace(/"/g, '\\"');
      let searchJql = `summary ~ "${safeQ}" ORDER BY updated DESC`;
      if (/^\d+$/.test(liveQuery)) {
        searchJql = `key = "${proj}-${liveQuery}" OR summary ~ "${safeQ}" ORDER BY updated DESC`;
      } else if (/^[A-Z]+-\d+$/i.test(liveQuery)) {
        searchJql = `key = "${liveQuery.toUpperCase()}"`;
      }
      try {
        const synced = await syncJiraTickets(user.userId, cfg, searchJql);
        syncedCount = synced.length;
      } catch {
        // Non-fatal if key doesn't exist or JQL fails
      }
    }

    let currentUser = cfg.currentUserDisplayName || "";
    if (!currentUser && cfg.email && cfg.apiToken) {
      try {
        const me = await testJiraConnection(cfg);
        currentUser = me.displayName || "";
        if (currentUser) {
          await saveJiraConfig(user.userId, {
            currentUserDisplayName: currentUser,
          });
        }
      } catch {
        // Non-fatal if offline or auth expired
      }
    }

    const tickets = await getCachedJiraTickets(user.userId);
    return NextResponse.json({
      configured: Boolean(cfg.email && cfg.apiToken),
      baseUrl: cfg.baseUrl,
      defaultProjectKey: cfg.defaultProjectKey,
      currentUser,
      syncedCount,
      tickets,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch Jira tickets";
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
    const db = await getDb();
    const now = new Date().toISOString();

    if (body.mode === "add_to_daily") {
      const ticketKey = String(body.ticketKey || "").trim();
      const summary = String(body.summary || "").trim();
      const date = String(body.date || now.slice(0, 10));
      if (!ticketKey || !summary) {
        return NextResponse.json(
          { error: "ticketKey and summary are required" },
          { status: 400 }
        );
      }
      const shortNum = ticketKey.replace(/^[A-Z]+-/, "");
      await db
        .prepare(
          `
        INSERT INTO daily_worklog_entries
          (user_id, date, task, status, ticket, comment, minutes, promoted_worklog_id, created_at, updated_at)
        VALUES (?, ?, ?, 'Todo', ?, '', 0, NULL, ?, ?)
      `
        )
        .run(user.userId, date, summary, shortNum, now, now);
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "worklog") {
      const ticketKey = String(body.ticketKey || "").trim();
      const minutes = parseDurationToMinutes(body.duration ?? "1h");
      const comment = String(body.comment || "");
      const date = String(body.date || now.slice(0, 10));
      if (!ticketKey || minutes <= 0) {
        return NextResponse.json(
          { error: "Valid ticketKey and duration are required" },
          { status: 400 }
        );
      }
      await addJiraWorklog({
        config: cfg,
        ticketKey,
        minutes,
        comment,
        startedDate: date,
      });
      if (body.alsoLocal) {
        await db
          .prepare(
            `
          INSERT INTO worklog_entries
            (user_id, date, type, partner, remarks, minutes, link, created_at, updated_at)
          VALUES (?, ?, 'Ticket', 'Ticket Development', ?, ?, ?, ?, ?)
        `
          )
          .run(
            user.userId,
            date,
            comment || ticketKey,
            minutes,
            `${cfg.baseUrl}/browse/${ticketKey}`,
            now,
            now
          );
      }
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "comment") {
      const ticketKey = String(body.ticketKey || "").trim();
      const comment = String(body.comment || "").trim();
      if (!ticketKey || !comment) {
        return NextResponse.json(
          { error: "ticketKey and comment are required" },
          { status: 400 }
        );
      }
      await addJiraComment({ config: cfg, ticketKey, comment });
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "transition") {
      const ticketKey = String(body.ticketKey || "").trim();
      const transitionId = String(body.transitionId || "").trim();
      const newStatusName = String(body.newStatusName || "").trim();
      if (!ticketKey || !transitionId) {
        return NextResponse.json(
          { error: "ticketKey and transitionId are required" },
          { status: 400 }
        );
      }
      await transitionJiraTicket({
        userId: user.userId,
        config: cfg,
        ticketKey,
        transitionId,
        newStatusName,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown mode" }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Jira action failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
