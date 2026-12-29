import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  ACTION_CATALOG,
  getUserAccessContext,
  recordAdminAudit,
  UserRole,
} from "@/lib/org";

const VALID_ROLES = new Set<UserRole>([
  "super_admin",
  "org_admin",
  "dept_manager",
  "member",
]);
const VALID_ACTIONS = new Set<string>(ACTION_CATALOG.map((a) => a.key));

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const access = await getUserAccessContext(user.userId, user.email);
  if (!access.permissions["admin.manage_users"]) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const targetUserId =
      typeof body.userId === "string" ? body.userId.trim() : "";
    if (!targetUserId) {
      return NextResponse.json({ error: "Missing userId" }, { status: 400 });
    }

    const db = await getDb();
    const now = new Date().toISOString();

    if (body.mode === "set_action_override") {
      if (!access.permissions["admin.manage_permissions"]) {
        return NextResponse.json(
          { error: "You do not have permission to allow/revoke user actions" },
          { status: 403 }
        );
      }
      const actionKey =
        typeof body.actionKey === "string" ? body.actionKey.trim() : "";
      const effect = body.effect;
      if (!VALID_ACTIONS.has(actionKey)) {
        return NextResponse.json({ error: "Invalid actionKey" }, { status: 400 });
      }
      if (effect === "inherit") {
        await db
          .prepare(
            "DELETE FROM user_action_overrides WHERE user_id = ? AND action_key = ?"
          )
          .run(targetUserId, actionKey);
      } else if (effect === "allow" || effect === "revoke") {
        await db
          .prepare(
            `INSERT INTO user_action_overrides (user_id, action_key, effect, updated_by, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(user_id, action_key) DO UPDATE SET
               effect = excluded.effect,
               updated_by = excluded.updated_by,
               updated_at = excluded.updated_at`
          )
          .run(targetUserId, actionKey, effect, user.email, now);
      } else {
        return NextResponse.json({ error: "Invalid effect" }, { status: 400 });
      }

      await recordAdminAudit({
        actorUserId: user.userId,
        actorEmail: user.email,
        targetType: "user_permission",
        targetId: targetUserId,
        action: `set_${effect}`,
        details: `${actionKey} → ${effect}`,
      });

      return NextResponse.json({ ok: true });
    }

    // Update user orgId, deptId, role
    const orgId =
      body.orgId === null || body.orgId === ""
        ? null
        : typeof body.orgId === "string"
        ? body.orgId.trim()
        : undefined;
    const deptId =
      body.deptId === null || body.deptId === ""
        ? null
        : typeof body.deptId === "string"
        ? body.deptId.trim()
        : undefined;
    const role =
      typeof body.role === "string" && VALID_ROLES.has(body.role as UserRole)
        ? (body.role as UserRole)
        : undefined;

    if (role === "super_admin" && access.role !== "super_admin") {
      return NextResponse.json(
        { error: "Only Super Admin can assign Super Admin role" },
        { status: 403 }
      );
    }

    const existing = await db
      .prepare("SELECT org_id, dept_id, role, email FROM users WHERE id = ?")
      .get<{
        org_id: string | null;
        dept_id: string | null;
        role: string;
        email: string;
      }>(targetUserId);

    if (!existing) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const nextOrg = orgId !== undefined ? orgId : existing.org_id;
    const nextDept = deptId !== undefined ? deptId : existing.dept_id;
    const nextRole = role !== undefined ? role : existing.role;

    if (existing.role === "super_admin" && nextRole !== "super_admin") {
      const countRow = await db
        .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin'")
        .get<{ cnt: number }>();
      if ((countRow?.cnt ?? 0) <= 1) {
        return NextResponse.json(
          { error: "Cannot demote the last remaining Super Admin" },
          { status: 400 }
        );
      }
    }

    await db
      .prepare("UPDATE users SET org_id = ?, dept_id = ?, role = ? WHERE id = ?")
      .run(nextOrg, nextDept, nextRole, targetUserId);

    await recordAdminAudit({
      actorUserId: user.userId,
      actorEmail: user.email,
      targetType: "user",
      targetId: targetUserId,
      action: "update_user",
      details: `${existing.email}: org=${nextOrg ?? "none"}, dept=${
        nextDept ?? "none"
      }, role=${nextRole}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update user";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
