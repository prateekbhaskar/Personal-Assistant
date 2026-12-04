import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { parseDurationToMinutes } from "@/lib/worklogs";

export interface RecurringTaskRow {
  id: number;
  task: string;
  ticket: string;
  comment: string;
  minutes: number;
  days_of_week: string;
  created_at: string;
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = await getDb();
  const tasks = await db
    .prepare(
      "SELECT id, task, ticket, comment, minutes, days_of_week, created_at FROM recurring_tasks WHERE user_id = ? ORDER BY id ASC"
    )
    .all<RecurringTaskRow>(user.userId);
  return NextResponse.json({ tasks });
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = (await request.json()) as {
      mode?: string;
      date?: string;
      task?: string;
      ticket?: string;
      comment?: string;
      duration?: string | number;
      daysOfWeek?: string;
    };
    const db = await getDb();
    const now = new Date().toISOString();

    if (body.mode === "apply_today") {
      const targetDate = body.date || now.slice(0, 10);
      const [y, m, d] = targetDate.split("-").map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat

      const templates = await db
        .prepare(
          "SELECT id, task, ticket, comment, minutes, days_of_week FROM recurring_tasks WHERE user_id = ?"
        )
        .all<RecurringTaskRow>(user.userId);

      const due = templates.filter((t) =>
        t.days_of_week
          .split(",")
          .map((s) => Number(s.trim()))
          .includes(dow)
      );
      if (due.length === 0) {
        return NextResponse.json({ ok: true, added: 0 });
      }

      const existing = await db
        .prepare(
          "SELECT task FROM daily_worklog_entries WHERE user_id = ? AND date = ?"
        )
        .all<{ task: string }>(user.userId, targetDate);
      const existingSet = new Set(
        existing.map((e) => e.task.trim().toLowerCase())
      );

      const stmts: Array<{ sql: string; args: (string | number)[] }> = [];
      for (const t of due) {
        if (existingSet.has(t.task.trim().toLowerCase())) continue;
        existingSet.add(t.task.trim().toLowerCase());
        stmts.push({
          sql: `
            INSERT INTO daily_worklog_entries
              (user_id, date, task, status, ticket, comment, minutes, promoted_worklog_id, created_at, updated_at)
            VALUES (?, ?, ?, 'Todo', ?, ?, ?, NULL, ?, ?)
          `,
          args: [
            user.userId,
            targetDate,
            t.task,
            t.ticket,
            t.comment,
            t.minutes,
            now,
            now,
          ],
        });
      }

      if (stmts.length > 0) {
        await db.batch(stmts);
      }
      return NextResponse.json({ ok: true, added: stmts.length });
    }

    const task = (body.task || "").trim();
    if (!task) {
      return NextResponse.json({ error: "Task is required" }, { status: 400 });
    }
    const ticket = (body.ticket || "").trim();
    const comment = (body.comment || "").trim();
    const minutes = parseDurationToMinutes(body.duration ?? 0);
    const daysOfWeek = (body.daysOfWeek || "1,2,3,4,5").trim();

    const res = await db
      .prepare(
        `
        INSERT INTO recurring_tasks (user_id, task, ticket, comment, minutes, days_of_week, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(user.userId, task, ticket, comment, minutes, daysOfWeek, now);

    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save recurring task";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  const db = await getDb();
  await db
    .prepare("DELETE FROM recurring_tasks WHERE user_id = ? AND id = ?")
    .run(user.userId, id);
  return NextResponse.json({ ok: true });
}
