import { getDb } from "./db";

export interface ActivityLogEntry {
  id: number;
  category: string;
  message: string;
  created_at: string;
}

export async function logActivity(
  userId: string,
  category: string,
  message: string
): Promise<void> {
  try {
    const db = await getDb();
    await db
      .prepare(
        "INSERT INTO activity_log (user_id, category, message, created_at) VALUES (?, ?, ?, ?)"
      )
      .run(userId, category, message, new Date().toISOString());
  } catch {
    // Non-fatal: activity logging must never break primary actions.
  }
}

export async function getRecentActivity(
  userId: string,
  limit = 60
): Promise<ActivityLogEntry[]> {
  const db = await getDb();
  return db
    .prepare(
      "SELECT id, category, message, created_at FROM activity_log WHERE user_id = ? ORDER BY id DESC LIMIT ?"
    )
    .all<ActivityLogEntry>(userId, limit);
}
