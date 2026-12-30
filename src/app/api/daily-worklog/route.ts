import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  createJiraIssue,
  deleteJiraWorklog,
  getJiraConfig,
  updateJiraWorklog,
} from "@/lib/jira";
import { logActivity } from "@/lib/activity";
import {
  buildJiraUrl,
  DAILY_STATUSES,
  DailyStatus,
  DailyWorklogRow,
  extractTicketKey,
  normalizeCsvDate,
  parseCsvLine,
  parseDurationToMinutes,
} from "@/lib/worklogs";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  const today = new Date().toISOString().slice(0, 10);
  const targetDate = date || today;

  const db = await getDb();
  const allRows = await db
    .prepare(
      `
      SELECT
        d.id, d.date, d.task, d.status, d.ticket, d.comment, d.minutes,
        d.promoted_worklog_id, d.created_at, d.updated_at,
        w.jira_worklog_id AS promoted_jira_worklog_id,
        w.link AS promoted_link
      FROM daily_worklog_entries d
      LEFT JOIN worklog_entries w ON d.promoted_worklog_id = w.id AND w.user_id = d.user_id
      WHERE d.user_id = ?
      ORDER BY d.date DESC, d.id DESC
    `
    )
    .all<DailyWorklogRow>(user.userId);

  const dateEntries = allRows.filter((r) => r.date === targetDate);
  const dayTotalMinutes = dateEntries.reduce(
    (sum, r) => sum + (r.minutes || 0),
    0
  );
  const existingTasksOnTarget = new Set(
    dateEntries.map((r) => r.task.trim().toLowerCase())
  );

  // Latest occurrence of each task before targetDate that is still Todo or Progress
  const seenTask = new Set<string>();
  const carryoverCandidates: DailyWorklogRow[] = [];
  for (const r of allRows) {
    if (r.date >= targetDate) continue;
    const key = r.task.trim().toLowerCase();
    if (seenTask.has(key)) continue;
    seenTask.add(key);
    if (
      (r.status === "Progress" || r.status === "Todo") &&
      !existingTasksOnTarget.has(key)
    ) {
      carryoverCandidates.push(r);
    }
  }

  return NextResponse.json({
    targetDate,
    dayTotalMinutes,
    entries: dateEntries,
    allEntries: allRows,
    carryoverCandidates,
  });
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const db = await getDb();
    const now = new Date().toISOString();

    if (body.mode === "create_jira") {
      const id = Number(body.id);
      if (!Number.isFinite(id)) {
        return NextResponse.json({ error: "Invalid id" }, { status: 400 });
      }
      const cfg = await getJiraConfig(user.userId);
      if (!cfg.email || !cfg.apiToken) {
        return NextResponse.json(
          { error: "Jira is not connected yet. Configure it in the Jira tab." },
          { status: 400 }
        );
      }
      const row = await db
        .prepare(
          "SELECT id, task, comment FROM daily_worklog_entries WHERE user_id = ? AND id = ?"
        )
        .get<{ id: number; task: string; comment: string }>(user.userId, id);
      if (!row) {
        return NextResponse.json({ error: "Task not found" }, { status: 404 });
      }
      const created = await createJiraIssue({
        userId: user.userId,
        config: cfg,
        projectKey: cfg.defaultProjectKey || "WP",
        summary: row.comment ? `${row.task} — ${row.comment}` : row.task,
        issueType:
          typeof body.issueType === "string" && body.issueType.trim()
            ? body.issueType.trim()
            : "Task",
      });
      await db
        .prepare(
          "UPDATE daily_worklog_entries SET ticket = ?, updated_at = ? WHERE user_id = ? AND id = ?"
        )
        .run(created.key, now, user.userId, id);
      await logActivity(user.userId, "jira", `Created Jira issue ${created.key} from daily task`);
      return NextResponse.json({
        ok: true,
        ticketKey: created.key,
        url: created.url,
      });
    }

    if (body.mode === "import_csv") {
      const csvText = typeof body.csv === "string" ? body.csv : "";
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
      const dateIdx = headerCols.findIndex((h) => h.includes("date"));
      const taskIdx = headerCols.findIndex((h) => h.includes("task"));
      const statusIdx = headerCols.findIndex((h) => h.includes("status"));
      const ticketIdx = headerCols.findIndex((h) => h.includes("ticket"));
      const commentIdx = headerCols.findIndex((h) => h.includes("comment"));
      const minIdx = headerCols.findIndex(
        (h) => h.includes("minute") || h.includes("duration") || h === "time"
      );

      if (dateIdx === -1 || taskIdx === -1) {
        return NextResponse.json(
          { error: "CSV header must contain 'Date' and 'Task' columns" },
          { status: 400 }
        );
      }

      const existing = await db
        .prepare(
          "SELECT date, task, ticket, comment FROM daily_worklog_entries WHERE user_id = ?"
        )
        .all<{
          date: string;
          task: string;
          ticket: string;
          comment: string;
        }>(user.userId);
      const sigs = new Set(
        existing.map(
          (r) =>
            `${r.date}|${r.task.trim().toLowerCase()}|${r.ticket
              .trim()
              .toLowerCase()}|${r.comment.trim().toLowerCase()}`
        )
      );

      const stmts: Array<{ sql: string; args: (string | number)[] }> = [];
      let skippedDuplicates = 0;
      let skippedInvalid = 0;

      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const iso = normalizeCsvDate(cols[dateIdx] ?? "");
        const task = (cols[taskIdx] ?? "").trim();
        if (!iso || !task) {
          skippedInvalid++;
          continue;
        }
        const rawStatus = (statusIdx !== -1 ? cols[statusIdx] : "Todo")?.trim();
        const status: DailyStatus = DAILY_STATUSES.includes(
          rawStatus as DailyStatus
        )
          ? (rawStatus as DailyStatus)
          : "Todo";
        const ticket = (ticketIdx !== -1 ? cols[ticketIdx] : "")?.trim() ?? "";
        const comment =
          (commentIdx !== -1 ? cols[commentIdx] : "")?.trim() ?? "";
        const minutes =
          minIdx !== -1 ? parseDurationToMinutes(cols[minIdx] ?? "") : 0;

        const sig = `${iso}|${task.toLowerCase()}|${ticket.toLowerCase()}|${comment.toLowerCase()}`;
        if (sigs.has(sig)) {
          skippedDuplicates++;
          continue;
        }
        sigs.add(sig);

        stmts.push({
          sql: `
            INSERT INTO daily_worklog_entries
              (user_id, date, task, status, ticket, comment, minutes, promoted_worklog_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
          `,
          args: [
            user.userId,
            iso,
            task,
            status,
            ticket,
            comment,
            minutes,
            now,
            now,
          ],
        });
      }

      if (stmts.length > 0) {
        await db.batch(stmts);
        await logActivity(user.userId, "import", `Imported ${stmts.length} daily worklog entries from CSV`);
      }

      return NextResponse.json({
        ok: true,
        importedCount: stmts.length,
        skippedDuplicates,
        skippedInvalid,
      });
    }

    if (body.mode === "carryover" && Array.isArray(body.ids)) {
      const targetDate = String(body.targetDate || now.slice(0, 10));
      const ids = body.ids.map(Number).filter((n: number) => Number.isFinite(n));
      if (ids.length === 0) {
        return NextResponse.json({ ok: true, copied: 0 });
      }
      const selectStmt = db.prepare(
        "SELECT task, status, ticket, comment FROM daily_worklog_entries WHERE user_id = ? AND id = ?"
      );
      const insertSql = `
        INSERT INTO daily_worklog_entries
          (user_id, date, task, status, ticket, comment, promoted_worklog_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
      `;
      const stmts: Array<{ sql: string; args: string[] }> = [];
      for (const id of ids) {
        const row = await selectStmt.get<{
          task: string;
          status: string;
          ticket: string;
          comment: string;
        }>(user.userId, id);
        if (!row) continue;
        stmts.push({
          sql: insertSql,
          args: [
            user.userId,
            targetDate,
            row.task,
            row.status === "Done" ? "Progress" : row.status,
            row.ticket,
            row.comment,
            now,
            now,
          ],
        });
      }
      await db.batch(stmts);
      return NextResponse.json({ ok: true, copied: stmts.length });
    }

    if (body.mode === "promote_bulk" && Array.isArray(body.items)) {
      const items = body.items as Array<{ id: number; duration?: string }>;
      const selectStmt = db.prepare(
        "SELECT id, date, task, ticket, comment, minutes, promoted_worklog_id FROM daily_worklog_entries WHERE user_id = ? AND id = ?"
      );
      const insertWlStmt = db.prepare(
        `
        INSERT INTO worklog_entries
          (user_id, date, type, partner, remarks, minutes, link, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      );
      const updateDailyStmt = db.prepare(
        "UPDATE daily_worklog_entries SET promoted_worklog_id = ?, updated_at = ? WHERE user_id = ? AND id = ?"
      );

      let promotedCount = 0;
      let skippedCount = 0;
      const promotedItems: Array<{
        worklogId: number;
        ticketKey: string;
        date: string;
        minutes: number;
        remarks: string;
      }> = [];

      for (const item of items) {
        const row = await selectStmt.get<{
          id: number;
          date: string;
          task: string;
          ticket: string;
          comment: string;
          minutes: number;
          promoted_worklog_id: number | null;
        }>(user.userId, Number(item.id));
        if (!row || row.promoted_worklog_id) {
          skippedCount++;
          continue;
        }
        const parsedOverride =
          item.duration !== undefined
            ? parseDurationToMinutes(item.duration)
            : 0;
        const minutes =
          parsedOverride > 0
            ? parsedOverride
            : row.minutes > 0
              ? row.minutes
              : 60;
        const wtype = /^\d+$/.test(row.ticket.trim())
          ? "Ticket"
          : row.ticket.trim() || "Adhoc";
        const partner =
          wtype === "Ticket"
            ? "Ticket Development"
            : wtype === "DSM"
              ? "Wealth"
              : "Adhoc task";
        const link = buildJiraUrl(row.ticket);
        const remarks = row.comment ? `${row.task} — ${row.comment}` : row.task;

        const res = await insertWlStmt.run(
          user.userId,
          row.date,
          wtype,
          partner,
          remarks,
          minutes,
          link,
          now,
          now
        );
        const worklogId = Number(res.lastInsertRowid);
        await updateDailyStmt.run(worklogId, now, user.userId, row.id);
        promotedCount++;

        const ticketKey = extractTicketKey(link);
        if (ticketKey && /^[A-Z]+-\d+$/i.test(ticketKey)) {
          promotedItems.push({
            worklogId,
            ticketKey,
            date: row.date,
            minutes,
            remarks,
          });
        }
      }

      return NextResponse.json({
        ok: true,
        promotedCount,
        skippedCount,
        promotedItems,
      });
    }

    if (body.mode === "promote") {
      const id = Number(body.id);
      const row = await db
        .prepare(
          "SELECT id, date, task, ticket, comment, minutes FROM daily_worklog_entries WHERE user_id = ? AND id = ?"
        )
        .get<{
          id: number;
          date: string;
          task: string;
          ticket: string;
          comment: string;
          minutes: number;
        }>(user.userId, id);
      if (!row) {
        return NextResponse.json({ error: "Task not found" }, { status: 404 });
      }
      const parsedOverride =
        body.duration !== undefined
          ? parseDurationToMinutes(body.duration)
          : 0;
      const minutes =
        parsedOverride > 0 ? parsedOverride : row.minutes > 0 ? row.minutes : 60;
      const wtype =
        typeof body.type === "string" && body.type.trim()
          ? body.type.trim()
          : /^\d+$/.test(row.ticket.trim())
            ? "Ticket"
            : row.ticket.trim() || "Adhoc";
      const partner =
        typeof body.partner === "string" && body.partner.trim()
          ? body.partner.trim()
          : wtype === "Ticket"
            ? "Ticket Development"
            : wtype === "DSM"
              ? "Wealth"
              : "Adhoc task";
      const link = buildJiraUrl(row.ticket);
      const remarks = row.comment ? `${row.task} — ${row.comment}` : row.task;

      const res = await db
        .prepare(
          `
          INSERT INTO worklog_entries
            (user_id, date, type, partner, remarks, minutes, link, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
        )
        .run(user.userId, row.date, wtype, partner, remarks, minutes, link, now, now);

      const worklogId = Number(res.lastInsertRowid);
      await db
        .prepare(
          "UPDATE daily_worklog_entries SET promoted_worklog_id = ?, updated_at = ? WHERE user_id = ? AND id = ?"
        )
        .run(worklogId, now, user.userId, id);

      return NextResponse.json({
        ok: true,
        worklogId,
        link,
        ticketKey: extractTicketKey(link),
        date: row.date,
        minutes,
        remarks,
      });
    }

    const task = typeof body.task === "string" ? body.task.trim() : "";
    if (!task) {
      return NextResponse.json({ error: "Task is required" }, { status: 400 });
    }
    const date =
      typeof body.date === "string" && body.date
        ? body.date
        : now.slice(0, 10);
    const status: DailyStatus = DAILY_STATUSES.includes(body.status)
      ? body.status
      : "Todo";
    const ticket = typeof body.ticket === "string" ? body.ticket.trim() : "";
    const comment = typeof body.comment === "string" ? body.comment.trim() : "";
    const minutes =
      body.duration !== undefined
        ? parseDurationToMinutes(body.duration)
        : body.minutes !== undefined
          ? Number(body.minutes) || 0
          : 0;

    const result = await db
      .prepare(
        `
        INSERT INTO daily_worklog_entries
          (user_id, date, task, status, ticket, comment, minutes, promoted_worklog_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
      `
      )
      .run(user.userId, date, task, status, ticket, comment, minutes, now, now);

    return NextResponse.json({ ok: true, id: Number(result.lastInsertRowid) });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save daily worklog";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }
    const db = await getDb();
    const existing = await db
      .prepare(
        "SELECT date, task, status, ticket, comment, minutes, promoted_worklog_id FROM daily_worklog_entries WHERE user_id = ? AND id = ?"
      )
      .get<{
        date: string;
        task: string;
        status: string;
        ticket: string;
        comment: string;
        minutes: number;
        promoted_worklog_id: number | null;
      }>(user.userId, id);

    if (!existing) {
      return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    }

    const nextDate =
      typeof body.date === "string" && body.date ? body.date : existing.date;
    const nextTask =
      typeof body.task === "string" ? body.task.trim() : existing.task;
    const nextStatus = DAILY_STATUSES.includes(body.status)
      ? body.status
      : existing.status;
    const nextTicket =
      typeof body.ticket === "string" ? body.ticket.trim() : existing.ticket;
    const nextComment =
      typeof body.comment === "string" ? body.comment.trim() : existing.comment;
    const nextMinutes =
      body.duration !== undefined
        ? parseDurationToMinutes(body.duration)
        : body.minutes !== undefined
          ? Number(body.minutes) || 0
          : existing.minutes;

    await db
      .prepare(
        `
      UPDATE daily_worklog_entries
      SET date = ?, task = ?, status = ?, ticket = ?, comment = ?, minutes = ?, updated_at = ?
      WHERE user_id = ? AND id = ?
    `
      )
      .run(
        nextDate,
        nextTask,
        nextStatus,
        nextTicket,
        nextComment,
        nextMinutes,
        new Date().toISOString(),
        user.userId,
        id
      );

    let jiraUpdated = false;
    let jiraError: string | undefined;

    if (existing.promoted_worklog_id) {
      const nextRemarks = nextComment ? `${nextTask} — ${nextComment}` : nextTask;
      const nowIso = new Date().toISOString();
      const effectiveMins = nextMinutes > 0 ? nextMinutes : 60;
      const wlRow = await db
        .prepare(
          "SELECT link, jira_worklog_id FROM worklog_entries WHERE user_id = ? AND id = ?"
        )
        .get<{ link: string; jira_worklog_id: string | null }>(
          user.userId,
          existing.promoted_worklog_id
        );
      const effectiveLink =
        body.ticket !== undefined ? buildJiraUrl(nextTicket) : wlRow?.link ?? "";

      if (body.ticket !== undefined) {
        await db
          .prepare(
            "UPDATE worklog_entries SET date = ?, remarks = ?, minutes = ?, link = ?, updated_at = ? WHERE user_id = ? AND id = ?"
          )
          .run(
            nextDate,
            nextRemarks,
            effectiveMins,
            effectiveLink,
            nowIso,
            user.userId,
            existing.promoted_worklog_id
          );
      } else {
        await db
          .prepare(
            "UPDATE worklog_entries SET date = ?, remarks = ?, minutes = ?, updated_at = ? WHERE user_id = ? AND id = ?"
          )
          .run(
            nextDate,
            nextRemarks,
            effectiveMins,
            nowIso,
            user.userId,
            existing.promoted_worklog_id
          );
      }

      if (wlRow?.jira_worklog_id && wlRow.jira_worklog_id !== "synced") {
        const ticketKey = extractTicketKey(effectiveLink);
        if (/^[A-Z]+-\d+$/i.test(ticketKey)) {
          try {
            const cfg = await getJiraConfig(user.userId);
            if (cfg.email && cfg.apiToken) {
              await updateJiraWorklog({
                config: cfg,
                ticketKey,
                worklogId: wlRow.jira_worklog_id,
                minutes: effectiveMins,
                comment: nextRemarks || ticketKey,
                startedDate: nextDate,
              });
              await db
                .prepare(
                  "UPDATE worklog_entries SET jira_synced_at = ? WHERE user_id = ? AND id = ?"
                )
                .run(nowIso, user.userId, existing.promoted_worklog_id);
              jiraUpdated = true;
              await logActivity(
                user.userId,
                "jira",
                `Updated Jira worklog on ${ticketKey} (${nextDate})`
              );
            }
          } catch (err) {
            jiraError =
              err instanceof Error ? err.message : "Jira worklog update failed";
          }
        }
      }
    }

    return NextResponse.json({ ok: true, jiraUpdated, jiraError });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update daily worklog";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    let ids: number[] = [];
    let deleteLinkedWorklog = false;
    let deleteFromJira = false;

    const qId = searchParams.get("id");
    if (qId) {
      const n = Number(qId);
      if (Number.isFinite(n) && n > 0) ids = [n];
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        ids?: unknown[];
        deleteLinkedWorklog?: boolean;
        deleteFromJira?: boolean;
      };
      if (Array.isArray(body.ids)) {
        ids = body.ids
          .map((x) => Number(x))
          .filter((n) => Number.isFinite(n) && n > 0);
      }
      deleteLinkedWorklog = Boolean(body.deleteLinkedWorklog);
      deleteFromJira = Boolean(body.deleteFromJira);
    }

    if (ids.length === 0) {
      return NextResponse.json({ error: "Invalid id(s)" }, { status: 400 });
    }

    const db = await getDb();
    const selectDailyStmt = db.prepare(
      "SELECT id, promoted_worklog_id FROM daily_worklog_entries WHERE user_id = ? AND id = ?"
    );
    const selectWlStmt = db.prepare(
      "SELECT id, link, jira_worklog_id FROM worklog_entries WHERE user_id = ? AND id = ?"
    );
    const deleteDailyStmt = db.prepare(
      "DELETE FROM daily_worklog_entries WHERE user_id = ? AND id = ?"
    );
    const deleteWlStmt = db.prepare(
      "DELETE FROM worklog_entries WHERE user_id = ? AND id = ?"
    );

    const cfg = deleteFromJira ? await getJiraConfig(user.userId) : null;
    let jiraDeletedCount = 0;
    const jiraErrors: string[] = [];

    for (const id of ids) {
      const dRow = await selectDailyStmt.get<{
        id: number;
        promoted_worklog_id: number | null;
      }>(user.userId, id);
      if (!dRow) continue;

      if (dRow.promoted_worklog_id && (deleteLinkedWorklog || deleteFromJira)) {
        const wRow = await selectWlStmt.get<{
          id: number;
          link: string;
          jira_worklog_id: string | null;
        }>(user.userId, dRow.promoted_worklog_id);
        if (
          wRow &&
          deleteFromJira &&
          cfg &&
          cfg.email &&
          cfg.apiToken &&
          wRow.jira_worklog_id &&
          wRow.jira_worklog_id !== "synced"
        ) {
          const ticketKey = extractTicketKey(wRow.link);
          if (ticketKey) {
            try {
              await deleteJiraWorklog({
                userId: user.userId,
                config: cfg,
                ticketKey,
                worklogId: wRow.jira_worklog_id,
              });
              jiraDeletedCount++;
            } catch (err) {
              jiraErrors.push(
                err instanceof Error ? err.message : `Failed on ${ticketKey}`
              );
            }
          }
        }
        if (wRow && deleteLinkedWorklog) {
          await deleteWlStmt.run(user.userId, wRow.id);
        }
      }

      await deleteDailyStmt.run(user.userId, id);
    }

    return NextResponse.json({
      ok: jiraErrors.length === 0,
      deletedCount: ids.length,
      jiraDeletedCount,
      jiraErrors,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to delete daily worklog(s)";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
