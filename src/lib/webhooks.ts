import crypto from "crypto";
import { getDb } from "./db";
import { parseJsonSafe } from "./org";

export async function emitOrgWebhook(
  orgId: string | null,
  event: string,
  payload: Record<string, unknown>
): Promise<void> {
  if (!orgId) return;
  try {
    const db = await getDb();
    const hooks = await db
      .prepare(
        "SELECT id, url, secret, events_json FROM webhooks WHERE org_id = ? AND active = 1"
      )
      .all<{
        id: number;
        url: string;
        secret: string;
        events_json: string;
      }>(orgId);

    const body = JSON.stringify({
      event,
      orgId,
      timestamp: new Date().toISOString(),
      data: payload,
    });

    for (const hook of hooks) {
      const events = parseJsonSafe<string[]>(hook.events_json, []);
      if (events.length > 0 && !events.includes(event) && !events.includes("*")) {
        continue;
      }
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-PA-Event": event,
      };
      if (hook.secret) {
        const sig = crypto
          .createHmac("sha256", hook.secret)
          .update(body)
          .digest("hex");
        headers["X-PA-Signature"] = `sha256=${sig}`;
      }
      await fetch(hook.url, {
        method: "POST",
        headers,
        body,
      }).catch(() => {});
    }
  } catch {
    // Non-blocking webhook dispatch
  }
}
