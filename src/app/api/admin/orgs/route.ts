import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getUserAccessContext, parseDomains, recordAdminAudit } from "@/lib/org";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const access = await getUserAccessContext(user.userId, user.email);
  if (!access.permissions["admin.manage_org"]) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json({ error: "Organization name is required" }, { status: 400 });
    }
    const id =
      typeof body.id === "string" && body.id.trim()
        ? body.id.trim()
        : `org_${crypto.randomUUID().slice(0, 8)}`;
    const slug = (
      typeof body.slug === "string" && body.slug.trim() ? body.slug.trim() : name
    )
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || id;
    const domain =
      typeof body.domain === "string"
        ? parseDomains(body.domain).join(", ")
        : "";
    const settingsJson = JSON.stringify(body.settings ?? {});
    const lockedKeysJson = JSON.stringify(
      Array.isArray(body.lockedKeys) ? body.lockedKeys : []
    );
    const now = new Date().toISOString();

    const db = await getDb();
    await db
      .prepare(
        `INSERT INTO organizations (id, name, slug, domain, settings_json, locked_keys_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           slug = excluded.slug,
           domain = excluded.domain,
           settings_json = excluded.settings_json,
           locked_keys_json = excluded.locked_keys_json,
           updated_at = excluded.updated_at`
      )
      .run(id, name, slug, domain, settingsJson, lockedKeysJson, now, now);

    await recordAdminAudit({
      actorUserId: user.userId,
      actorEmail: user.email,
      targetType: "organization",
      targetId: id,
      action: body.id ? "update_org" : "create_org",
      details: `Saved organization "${name}" (${slug})`,
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save organization";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const access = await getUserAccessContext(user.userId, user.email);
  if (access.role !== "super_admin") {
    return NextResponse.json({ error: "Only Super Admin can delete organizations" }, { status: 403 });
  }

  const id = request.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Missing organization id" }, { status: 400 });
  }

  const db = await getDb();
  await db.batch([
    { sql: "UPDATE users SET org_id = NULL, dept_id = NULL WHERE org_id = ?", args: [id] },
    { sql: "DELETE FROM org_holidays WHERE org_id = ?", args: [id] },
    { sql: "DELETE FROM departments WHERE org_id = ?", args: [id] },
    { sql: "DELETE FROM organizations WHERE id = ?", args: [id] },
  ]);

  await recordAdminAudit({
    actorUserId: user.userId,
    actorEmail: user.email,
    targetType: "organization",
    targetId: id,
    action: "delete_org",
    details: `Deleted organization ${id}`,
  });

  return NextResponse.json({ ok: true });
}
