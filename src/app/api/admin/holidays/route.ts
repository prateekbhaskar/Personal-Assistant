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
  if (!access.permissions["admin.manage_org"] && !access.permissions["admin.manage_dept"]) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const orgId = typeof body.orgId === "string" ? body.orgId.trim() : "";
    const deptId = typeof body.deptId === "string" ? body.deptId.trim() : "";
    const date = typeof body.date === "string" ? body.date.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const isOptional = body.isOptional ? 1 : 0;

    if (!orgId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !name) {
      return NextResponse.json(
        { error: "orgId, valid YYYY-MM-DD date, and holiday name are required" },
        { status: 400 }
      );
    }

    const db = await getDb();
    const res = await db
      .prepare(
        `INSERT INTO org_holidays (org_id, dept_id, date, name, is_optional, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(orgId, deptId, date, name, isOptional, new Date().toISOString());

    await recordAdminAudit({
      actorUserId: user.userId,
      actorEmail: user.email,
      targetType: "holiday",
      targetId: String(Number(res.lastInsertRowid)),
      action: "add_holiday",
      details: `${date} — ${name} (org=${orgId}${deptId ? `, dept=${deptId}` : ""})`,
    });

    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to add holiday";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const access = await getUserAccessContext(user.userId, user.email);
  if (!access.permissions["admin.manage_org"] && !access.permissions["admin.manage_dept"]) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "Invalid holiday id" }, { status: 400 });
  }

  const db = await getDb();
  await db.prepare("DELETE FROM org_holidays WHERE id = ?").run(id);

  await recordAdminAudit({
    actorUserId: user.userId,
    actorEmail: user.email,
    targetType: "holiday",
    targetId: String(id),
    action: "delete_holiday",
    details: `Removed holiday #${id}`,
  });

  return NextResponse.json({ ok: true });
}
