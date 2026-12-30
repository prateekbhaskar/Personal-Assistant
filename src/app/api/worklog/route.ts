import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  addJiraWorklog,
  deleteJiraWorklog,
  getIssueMyWorklogs,
  getJiraConfig,
  testJiraConnection,
  updateJiraWorklog,
} from "@/lib/jira";
import { logActivity } from "@/lib/activity";
import { hasPermission, getUserAccessContext } from "@/lib/org";
import { emitOrgWebhook } from "@/lib/webhooks";
import {
  buildJiraUrl,
  ComputedWorklogRow,
  extractTicketKey,
  normalizeCsvDate,
  parseCsvLine,
  parseDurationToMinutes,
  WorklogRow,
} from "@/lib/worklogs";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = await getDb();
  const rows = await db
    .prepare(
      "SELECT id, date, type, partner, remarks, minutes, link, jira_worklog_id, jira_synced_at, created_at, updated_at FROM worklog_entries WHERE user_id = ? ORDER BY date DESC, id DESC"
    )
    .all<WorklogRow>(user.userId);

  const dayTotals = new Map<string, number>();
  const ticketTotals = new Map<string, number>();
  const ticketCounts = new Map<string, number>();

  for (const r of rows) {
    dayTotals.set(r.date, (dayTotals.get(r.date) ?? 0) + r.minutes);
    if (r.link) {
      ticketTotals.set(r.link, (ticketTotals.get(r.link) ?? 0) + r.minutes);
      ticketCounts.set(r.link, (ticketCounts.get(r.link) ?? 0) + 1);
    }
  }

  const entries: ComputedWorklogRow[] = rows.map((r) => ({
    ...r,
    dayTotalMinutes: dayTotals.get(r.date) ?? r.minutes,
    ticketTotalMinutes: r.link ? ticketTotals.get(r.link) ?? r.minutes : 0,
    ticketCount: r.link ? ticketCounts.get(r.link) ?? 1 : 0,
  }));

  const daySummaries = Array.from(dayTotals.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, totalMinutes]) => ({
      date,
      totalMinutes,
      entryCount: rows.filter((r) => r.date === date).length,
    }));

  const cachedTickets = await db
    .prepare(
      "SELECT ticket_key, summary FROM jira_tickets_cache WHERE user_id = ?"
    )
    .all<{ ticket_key: string; summary: string }>(user.userId);
  const ticketSummaryMap = new Map<string, string>();
  for (const t of cachedTickets) {
    if (t.ticket_key && t.summary) {
      ticketSummaryMap.set(t.ticket_key, t.summary);
    }
  }

  const ticketSummaries = Array.from(ticketTotals.entries())
    .sort(([, a], [, b]) => b - a)
    .map(([link, totalMinutes]) => {
      const ticketKey = extractTicketKey(link);
      return {
        link,
        ticketKey,
        ticketSummary: ticketSummaryMap.get(ticketKey) ?? "",
        totalMinutes,
        count: ticketCounts.get(link) ?? 0,
      };
    });

  return NextResponse.json({
    entries,
    daySummaries,
    ticketSummaries,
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

    if (body.mode === "import_csv") {
      if (!(await hasPermission(user.userId, "worklog.import_csv"))) {
        return NextResponse.json({ error: "Action revoked by admin" }, { status: 403 });
      }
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
      const typeIdx = headerCols.findIndex((h) => h.includes("type"));
      const partnerIdx = headerCols.findIndex((h) => h.includes("partner"));
      const remarksIdx = headerCols.findIndex(
        (h) => h.includes("remark") || h.includes("summary")
      );
      const minIdx = headerCols.findIndex(
        (h) => h.includes("minute") || h.includes("duration") || h === "time"
      );
      const linkIdx = headerCols.findIndex(
        (h) => h.includes("link") || h.includes("ticket") || h.includes("url")
      );
      const jiraWorklogIdIdx = headerCols.findIndex(
        (h) =>
          h.includes("jira worklog id") ||
          h === "jira_worklog_id" ||
          h === "jira id"
      );
      const jiraSyncedAtIdx = headerCols.findIndex(
        (h) =>
          h.includes("jira synced") ||
          h === "jira_synced_at" ||
          h === "synced at"
      );
      const syncedFlagIdx = headerCols.findIndex(
        (h) => h === "synced" || h === "jira status"
      );

      if (dateIdx === -1 || (remarksIdx === -1 && linkIdx === -1)) {
        return NextResponse.json(
          { error: "CSV header must contain 'Date' and 'Remarks' (or 'Link') columns" },
          { status: 400 }
        );
      }

      const existing = await db
        .prepare(
          "SELECT date, type, remarks, minutes, link FROM worklog_entries WHERE user_id = ?"
        )
        .all<{
          date: string;
          type: string;
          remarks: string;
          minutes: number;
          link: string;
        }>(user.userId);
      const sigs = new Set(
        existing.map(
          (r) =>
            `${r.date}|${r.type.trim().toLowerCase()}|${r.remarks
              .trim()
              .toLowerCase()}|${r.minutes}|${r.link.trim().toLowerCase()}`
        )
      );

      const existingDaily = await db
        .prepare(
          "SELECT date, task, ticket FROM daily_worklog_entries WHERE user_id = ?"
        )
        .all<{ date: string; task: string; ticket: string }>(user.userId);
      const dailySigs = new Set(
        existingDaily.map(
          (d) =>
            `${d.date}|${d.task.trim().toLowerCase()}|${d.ticket
              .trim()
              .toLowerCase()}`
        )
      );

      const insertWlStmt = db.prepare(`
        INSERT INTO worklog_entries
          (user_id, date, type, partner, remarks, minutes, link, jira_worklog_id, jira_synced_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertDailyStmt = db.prepare(`
        INSERT INTO daily_worklog_entries
          (user_id, date, task, status, ticket, comment, minutes, promoted_worklog_id, created_at, updated_at)
        VALUES (?, ?, ?, 'Done', ?, '', ?, ?, ?, ?)
      `);

      let importedCount = 0;
      let dailyCreatedCount = 0;
      let skippedDuplicates = 0;
      let skippedInvalid = 0;

      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const iso = normalizeCsvDate(cols[dateIdx] ?? "");
        const remarks =
          (remarksIdx !== -1 ? cols[remarksIdx] : "")?.trim() ?? "";
        const rawLink = (linkIdx !== -1 ? cols[linkIdx] : "")?.trim() ?? "";
        const link = buildJiraUrl(rawLink) || rawLink;
        if (!iso || (!remarks && !link)) {
          skippedInvalid++;
          continue;
        }
        const type =
          (typeIdx !== -1 ? cols[typeIdx] : "Ticket")?.trim() || "Ticket";
        const partner =
          (partnerIdx !== -1 ? cols[partnerIdx] : "")?.trim() ?? "";
        const minutes =
          minIdx !== -1 ? parseDurationToMinutes(cols[minIdx] ?? "") : 0;

        let jiraWorklogId: string | null =
          jiraWorklogIdIdx !== -1
            ? (cols[jiraWorklogIdIdx] ?? "").trim() || null
            : null;
        let jiraSyncedAt: string | null =
          jiraSyncedAtIdx !== -1
            ? (cols[jiraSyncedAtIdx] ?? "").trim() || null
            : null;
        if (!jiraWorklogId && syncedFlagIdx !== -1) {
          const flagVal = (cols[syncedFlagIdx] ?? "").trim().toLowerCase();
          if (flagVal === "yes" || flagVal === "true" || flagVal === "synced") {
            jiraWorklogId = "synced";
            jiraSyncedAt = jiraSyncedAt || now;
          }
        }
        if (jiraWorklogId && !jiraSyncedAt) {
          jiraSyncedAt = now;
        }

        const sig = `${iso}|${type.toLowerCase()}|${remarks.toLowerCase()}|${minutes}|${link.toLowerCase()}`;
        if (sigs.has(sig)) {
          skippedDuplicates++;
          continue;
        }
        sigs.add(sig);

        const wlRes = await insertWlStmt.run(
          user.userId,
          iso,
          type,
          partner,
          remarks,
          minutes,
          link,
          jiraWorklogId,
          jiraSyncedAt,
          now,
          now
        );
        const worklogId = Number(wlRes.lastInsertRowid);
        importedCount++;

        const ticketKey = extractTicketKey(link);
        const dailyTask = remarks || ticketKey || type;
        const dailySig = `${iso}|${dailyTask.trim().toLowerCase()}|${ticketKey
          .trim()
          .toLowerCase()}`;
        if (!dailySigs.has(dailySig)) {
          dailySigs.add(dailySig);
          await insertDailyStmt.run(
            user.userId,
            iso,
            dailyTask,
            ticketKey,
            minutes,
            worklogId,
            now,
            now
          );
          dailyCreatedCount++;
        }
      }

      if (importedCount > 0) {
        await logActivity(
          user.userId,
          "import",
          `Imported ${importedCount} worklog entries from CSV (${dailyCreatedCount} synced to Daily)`
        );
      }

      return NextResponse.json({
        ok: true,
        importedCount,
        dailyCreatedCount,
        skippedDuplicates,
        skippedInvalid,
      });
    }

    if (body.mode === "push_jira") {
      if (!(await hasPermission(user.userId, "jira.push_worklog"))) {
        return NextResponse.json({ error: "Action revoked by admin" }, { status: 403 });
      }
      const cfg = await getJiraConfig(user.userId);
      if (!cfg.email || !cfg.apiToken) {
        return NextResponse.json(
          { error: "Jira is not connected yet. Configure it in the Jira tab." },
          { status: 400 }
        );
      }
      const rawIds = Array.isArray(body.ids) ? body.ids : [];
      const ids = rawIds.map((x: unknown) => Number(x)).filter((n: number) => Number.isFinite(n) && n > 0);
      if (ids.length === 0) {
        return NextResponse.json(
          { error: "No worklog entry IDs provided" },
          { status: 400 }
        );
      }

      const selectStmt = db.prepare(
        "SELECT id, date, remarks, minutes, link, jira_worklog_id FROM worklog_entries WHERE user_id = ? AND id = ?"
      );
      const updateStmt = db.prepare(
        "UPDATE worklog_entries SET jira_worklog_id = ?, jira_synced_at = ?, updated_at = ? WHERE user_id = ? AND id = ?"
      );

      let myAccountId: string | null = null;
      try {
        const me = await testJiraConnection(cfg);
        myAccountId = me.accountId;
      } catch {
        myAccountId = null;
      }

      const claimedRows = await db
        .prepare(
          "SELECT jira_worklog_id FROM worklog_entries WHERE user_id = ? AND jira_worklog_id IS NOT NULL AND jira_worklog_id != ''"
        )
        .all<{ jira_worklog_id: string }>(user.userId);
      const claimedJiraIds = new Set(claimedRows.map((r) => r.jira_worklog_id));
      const issueWorklogsCache = new Map<
        string,
        Array<{ id: string; date: string; minutes: number }>
      >();

      let pushedCount = 0;
      let linkedExistingCount = 0;
      let skippedCount = 0;
      const errors: string[] = [];

      for (const id of ids) {
        const row = await selectStmt.get<{
          id: number;
          date: string;
          remarks: string;
          minutes: number;
          link: string;
          jira_worklog_id: string | null;
        }>(user.userId, id);
        if (!row || row.jira_worklog_id || row.minutes <= 0 || !row.link) {
          skippedCount++;
          continue;
        }
        const ticketKey = extractTicketKey(row.link);
        if (!/^[A-Z]+-\d+$/i.test(ticketKey)) {
          skippedCount++;
          continue;
        }
        try {
          if (myAccountId) {
            const upperKey = ticketKey.toUpperCase();
            let remoteWorklogs = issueWorklogsCache.get(upperKey);
            if (!remoteWorklogs) {
              remoteWorklogs = await getIssueMyWorklogs({
                config: cfg,
                ticketKey: upperKey,
                accountId: myAccountId,
              });
              issueWorklogsCache.set(upperKey, remoteWorklogs);
            }
            const existingMatch = remoteWorklogs.find(
              (wl) =>
                wl.date === row.date &&
                wl.minutes === row.minutes &&
                !claimedJiraIds.has(wl.id)
            );
            if (existingMatch) {
              claimedJiraIds.add(existingMatch.id);
              await updateStmt.run(
                existingMatch.id,
                now,
                now,
                user.userId,
                row.id
              );
              linkedExistingCount++;
              continue;
            }
          }

          const wl = (await addJiraWorklog({
            config: cfg,
            ticketKey,
            minutes: row.minutes,
            comment: row.remarks || ticketKey,
            startedDate: row.date,
          })) as { id?: string | number };
          const wlId = wl?.id ? String(wl.id) : "synced";
          claimedJiraIds.add(wlId);
          await updateStmt.run(wlId, now, now, user.userId, row.id);
          pushedCount++;
        } catch (err) {
          errors.push(
            `${ticketKey} (${row.date}): ${
              err instanceof Error ? err.message : "Failed"
            }`
          );
        }
      }

      await logActivity(
        user.userId,
        "jira",
        `Pushed ${pushedCount} worklog(s) to Jira${
          linkedExistingCount ? `, linked ${linkedExistingCount} existing` : ""
        }${errors.length ? ` (${errors.length} error(s))` : ""}`
      );
      const acc = await getUserAccessContext(user.userId, user.email);
      await emitOrgWebhook(acc.orgId, "jira.synced", {
        userId: user.userId,
        pushedCount,
        linkedExistingCount,
      });

      return NextResponse.json({
        ok: errors.length === 0,
        pushedCount,
        linkedExistingCount,
        skippedCount,
        errors,
      });
    }

    if (body.mode === "template") {
      const date =
        typeof body.date === "string" && body.date
          ? body.date
          : now.slice(0, 10);
      const insertSql = `
        INSERT INTO worklog_entries
          (user_id, date, type, partner, remarks, minutes, link, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await db.batch([
        {
          sql: insertSql,
          args: [
            user.userId,
            date,
            "Daily Task",
            "Jira / Gantt Update",
            "Jira / Gantt Update",
            15,
            "",
            now,
            now,
          ],
        },
        {
          sql: insertSql,
          args: [
            user.userId,
            date,
            "DSM",
            "Wealth",
            "Wealth DSM",
            30,
            "",
            now,
            now,
          ],
        },
      ]);
      return NextResponse.json({ ok: true, added: 2 });
    }

    const date =
      typeof body.date === "string" && body.date
        ? body.date
        : now.slice(0, 10);
    const type =
      typeof body.type === "string" && body.type.trim()
        ? body.type.trim()
        : "Ticket";
    const partner =
      typeof body.partner === "string" ? body.partner.trim() : "";
    const remarks =
      typeof body.remarks === "string" ? body.remarks.trim() : "";
    const minutes = parseDurationToMinutes(body.duration ?? body.minutes ?? 0);
    const rawLink = typeof body.link === "string" ? body.link.trim() : "";
    const link = buildJiraUrl(rawLink) || rawLink;

    if (!remarks && !link) {
      return NextResponse.json(
        { error: "Remarks or Jira Link is required" },
        { status: 400 }
      );
    }

    const result = await db
      .prepare(
        `
        INSERT INTO worklog_entries
          (user_id, date, type, partner, remarks, minutes, link, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(user.userId, date, type, partner, remarks, minutes, link, now, now);

    return NextResponse.json({ ok: true, id: Number(result.lastInsertRowid) });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save worklog";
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
        "SELECT date, type, partner, remarks, minutes, link, jira_worklog_id FROM worklog_entries WHERE user_id = ? AND id = ?"
      )
      .get<{
        date: string;
        type: string;
        partner: string;
        remarks: string;
        minutes: number;
        link: string;
        jira_worklog_id: string | null;
      }>(user.userId, id);

    if (!existing) {
      return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    }

    const nextDate =
      typeof body.date === "string" && body.date ? body.date : existing.date;
    const nextType =
      typeof body.type === "string" && body.type.trim()
        ? body.type.trim()
        : existing.type;
    const nextPartner =
      typeof body.partner === "string"
        ? body.partner.trim()
        : existing.partner;
    const nextRemarks =
      typeof body.remarks === "string"
        ? body.remarks.trim()
        : existing.remarks;
    const nextMinutes =
      body.duration !== undefined
        ? parseDurationToMinutes(body.duration)
        : body.minutes !== undefined
          ? Number(body.minutes)
          : existing.minutes;
    const rawLink =
      typeof body.link === "string" ? body.link.trim() : existing.link;
    const nextLink = buildJiraUrl(rawLink) || rawLink;

    await db
      .prepare(
        `
      UPDATE worklog_entries
      SET date = ?, type = ?, partner = ?, remarks = ?, minutes = ?, link = ?, updated_at = ?
      WHERE user_id = ? AND id = ?
    `
      )
      .run(
        nextDate,
        nextType,
        nextPartner,
        nextRemarks,
        nextMinutes,
        nextLink,
        new Date().toISOString(),
        user.userId,
        id
      );

    const nowIso = new Date().toISOString();
    const sepIdx = nextRemarks.indexOf(" — ");
    const nextDailyTask =
      sepIdx >= 0 ? nextRemarks.slice(0, sepIdx).trim() : nextRemarks;
    const nextDailyComment =
      sepIdx >= 0 ? nextRemarks.slice(sepIdx + 3).trim() : "";

    if (body.link !== undefined) {
      const tKey = extractTicketKey(nextLink);
      const shortTicket = tKey ? tKey.replace(/^[A-Z]+-/, "") : nextLink;
      await db
        .prepare(
          "UPDATE daily_worklog_entries SET date = ?, task = ?, comment = ?, minutes = ?, ticket = ?, updated_at = ? WHERE user_id = ? AND promoted_worklog_id = ?"
        )
        .run(
          nextDate,
          nextDailyTask,
          nextDailyComment,
          nextMinutes,
          shortTicket,
          nowIso,
          user.userId,
          id
        );
    } else {
      await db
        .prepare(
          "UPDATE daily_worklog_entries SET date = ?, task = ?, comment = ?, minutes = ?, updated_at = ? WHERE user_id = ? AND promoted_worklog_id = ?"
        )
        .run(
          nextDate,
          nextDailyTask,
          nextDailyComment,
          nextMinutes,
          nowIso,
          user.userId,
          id
        );
    }

    let jiraUpdated = false;
    let jiraError: string | undefined;
    if (
      existing.jira_worklog_id &&
      existing.jira_worklog_id !== "synced" &&
      nextMinutes > 0
    ) {
      const ticketKey = extractTicketKey(nextLink);
      if (/^[A-Z]+-\d+$/i.test(ticketKey)) {
        try {
          const cfg = await getJiraConfig(user.userId);
          if (cfg.email && cfg.apiToken) {
            await updateJiraWorklog({
              config: cfg,
              ticketKey,
              worklogId: existing.jira_worklog_id,
              minutes: nextMinutes,
              comment: nextRemarks || ticketKey,
              startedDate: nextDate,
            });
            await db
              .prepare(
                "UPDATE worklog_entries SET jira_synced_at = ? WHERE user_id = ? AND id = ?"
              )
              .run(nowIso, user.userId, id);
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

    return NextResponse.json({ ok: true, jiraUpdated, jiraError });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update worklog";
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
    let deleteFromJira = searchParams.get("deleteFromJira") === "true";

    const qId = searchParams.get("id");
    if (qId) {
      const n = Number(qId);
      if (Number.isFinite(n) && n > 0) ids = [n];
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        ids?: unknown[];
        deleteFromJira?: boolean;
      };
      if (Array.isArray(body.ids)) {
        ids = body.ids
          .map((x) => Number(x))
          .filter((n) => Number.isFinite(n) && n > 0);
      }
      if (body.deleteFromJira !== undefined) {
        deleteFromJira = Boolean(body.deleteFromJira);
      }
    }

    if (ids.length === 0) {
      return NextResponse.json({ error: "Invalid id(s)" }, { status: 400 });
    }

    const db = await getDb();
    const selectStmt = db.prepare(
      "SELECT id, link, jira_worklog_id FROM worklog_entries WHERE user_id = ? AND id = ?"
    );
    const clearPromotedStmt = db.prepare(
      "UPDATE daily_worklog_entries SET promoted_worklog_id = NULL WHERE user_id = ? AND promoted_worklog_id = ?"
    );
    const deleteStmt = db.prepare(
      "DELETE FROM worklog_entries WHERE user_id = ? AND id = ?"
    );

    let jiraDeletedCount = 0;
    const jiraErrors: string[] = [];
    const cfg = deleteFromJira ? await getJiraConfig(user.userId) : null;

    for (const id of ids) {
      const row = await selectStmt.get<{
        id: number;
        link: string;
        jira_worklog_id: string | null;
      }>(user.userId, id);
      if (!row) continue;

      if (
        deleteFromJira &&
        cfg &&
        cfg.email &&
        cfg.apiToken &&
        row.jira_worklog_id &&
        row.jira_worklog_id !== "synced"
      ) {
        const ticketKey = extractTicketKey(row.link);
        if (ticketKey) {
          try {
            await deleteJiraWorklog({
              userId: user.userId,
              config: cfg,
              ticketKey,
              worklogId: row.jira_worklog_id,
            });
            jiraDeletedCount++;
          } catch (err) {
            jiraErrors.push(
              err instanceof Error ? err.message : `Failed on ${ticketKey}`
            );
          }
        }
      }

      await clearPromotedStmt.run(user.userId, id);
      await deleteStmt.run(user.userId, id);
    }

    return NextResponse.json({
      ok: jiraErrors.length === 0,
      deletedCount: ids.length,
      jiraDeletedCount,
      jiraErrors,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to delete worklog(s)";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
