import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getUserAccessContext, recordAdminAudit } from "@/lib/org";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const access = await getUserAccessContext(user.userId, user.email);
  if (!access.permissions["admin.manage_dept"]) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const orgId = typeof body.orgId === "string" ? body.orgId.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!orgId || !name) {
      return NextResponse.json(
        { error: "Organization and Department name are required" },
        { status: 400 }
      );
    }

    if (access.role !== "super_admin" && access.orgId && access.orgId !== orgId) {
      return NextResponse.json({ error: "Cannot manage departments outside your organization" }, { status: 403 });
    }

    const id =
      typeof body.id === "string" && body.id.trim()
        ? body.id.trim()
        : `dept_${crypto.randomUUID().slice(0, 8)}`;
    const settingsJson = JSON.stringify(body.settings ?? {});
    const lockedKeysJson = JSON.stringify(
      Array.isArray(body.lockedKeys) ? body.lockedKeys : []
    );
    const now = new Date().toISOString();

    const db = await getDb();
    await db
      .prepare(
        `INSERT INTO departments (id, org_id, name, settings_json, locked_keys_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           org_id = excluded.org_id,
           name = excluded.name,
           settings_json = excluded.settings_json,
           locked_keys_json = excluded.locked_keys_json,
           updated_at = excluded.updated_at`
      )
      .run(id, orgId, name, settingsJson, lockedKeysJson, now, now);

    await recordAdminAudit({
      actorUserId: user.userId,
      actorEmail: user.email,
      targetType: "department",
      targetId: id,
      action: body.id ? "update_dept" : "create_dept",
      details: `Saved department "${name}" under org ${orgId}`,
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save department";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const access = await getUserAccessContext(user.userId, user.email);
  if (!access.permissions["admin.manage_dept"]) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const id = request.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Missing department id" }, { status: 400 });
  }

  const db = await getDb();
  await db.batch([
    { sql: "UPDATE users SET dept_id = NULL WHERE dept_id = ?", args: [id] },
    { sql: "DELETE FROM org_holidays WHERE dept_id = ?", args: [id] },
    { sql: "DELETE FROM departments WHERE id = ?", args: [id] },
  ]);

  await recordAdminAudit({
    actorUserId: user.userId,
    actorEmail: user.email,
    targetType: "department",
    targetId: id,
    action: "delete_dept",
    details: `Deleted department ${id}`,
  });

  return NextResponse.json({ ok: true });
}
