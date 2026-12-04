import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const date =
    request.nextUrl.searchParams.get("date") ||
    new Date().toISOString().slice(0, 10);

  const db = await getDb();
  const [pinnedRow, dateRow] = await Promise.all([
    db
      .prepare(
        "SELECT content, updated_at FROM user_notes WHERE user_id = ? AND note_key = 'pinned'"
      )
      .get<{ content: string; updated_at: string }>(user.userId),
    db
      .prepare(
        "SELECT content, updated_at FROM user_notes WHERE user_id = ? AND note_key = ?"
      )
      .get<{ content: string; updated_at: string }>(user.userId, date),
  ]);

  return NextResponse.json({
    date,
    pinned: pinnedRow?.content ?? "",
    pinnedUpdatedAt: pinnedRow?.updated_at ?? "",
    daily: dateRow?.content ?? "",
    dailyUpdatedAt: dateRow?.updated_at ?? "",
  });
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = (await request.json()) as {
      noteKey?: string;
      content?: string;
    };
    const noteKey = (body.noteKey || "").trim();
    if (!noteKey || (noteKey !== "pinned" && !/^\d{4}-\d{2}-\d{2}$/.test(noteKey))) {
      return NextResponse.json({ error: "Invalid noteKey" }, { status: 400 });
    }
    const content = typeof body.content === "string" ? body.content : "";
    const now = new Date().toISOString();
    const db = await getDb();

    await db
      .prepare(
        `
        INSERT INTO user_notes (user_id, note_key, content, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, note_key) DO UPDATE SET
          content = excluded.content,
          updated_at = excluded.updated_at
      `
      )
      .run(user.userId, noteKey, content, now);

    return NextResponse.json({ ok: true, updatedAt: now });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save note";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
