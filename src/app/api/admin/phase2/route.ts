import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getComputedTimeline } from "@/lib/calendar-repo";
import { formatIsoDate, summarizeDays } from "@/lib/calendar";
import { getUserAccessContext, recordAdminAudit } from "@/lib/org";
import { emitOrgWebhook } from "@/lib/webhooks";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await getUserAccessContext(user.userId, user.email);
  if (!access.permissions["admin.access"]) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = await getDb();
  const mode = request.nextUrl.searchParams.get("mode") || "overview";
  const month =
    request.nextUrl.searchParams.get("month") || formatIsoDate(new Date()).slice(0, 7);
  const orgIdFilter = request.nextUrl.searchParams.get("orgId") || access.orgId || "";
  const deptIdFilter = request.nextUrl.searchParams.get("deptId") || "";

  if (mode === "payroll_csv" || mode === "effort_rollup") {
    const users = await db
      .prepare(
        `SELECT u.id, u.name, u.email, u.org_id, u.dept_id, d.name AS dept_name
         FROM users u
         LEFT JOIN departments d ON d.id = u.dept_id
         WHERE (? = '' OR u.org_id = ?) AND (? = '' OR u.dept_id = ?)
         ORDER BY u.name ASC, u.email ASC`
      )
      .all<{
        id: string;
        name: string;
        email: string;
        org_id: string | null;
        dept_id: string | null;
        dept_name: string | null;
      }>(orgIdFilter, orgIdFilter, deptIdFilter, deptIdFilter);

    if (mode === "payroll_csv") {
      const lines = [
        "Name,Email,Department,Cycle,Start,End,WFO,WFH,Leave,HD,CO+,CO-,Holiday,WO,EC,LC,WFO %",
      ];
      for (const u of users) {
        const { days, activeRange } = await getComputedTimeline(u.id, {
          month,
          mode: "cycle",
        });
        const periodDays = days.filter(
          (d) => d.date >= activeRange.startDate && d.date <= activeRange.endDate
        );
        const s = summarizeDays(month, periodDays);
        lines.push(
          [
            `"${(u.name || u.email).replace(/"/g, '""')}"`,
            u.email,
            `"${(u.dept_name || "Personal").replace(/"/g, '""')}"`,
            month,
            activeRange.startDate,
            activeRange.endDate,
            s.WFO,
            s.WFH,
            s.Leave,
            s.HD,
            s["CO+"],
            s["CO-"],
            s.Holiday,
            s.WO,
            s.earlyCheckout,
            s.lateCheckin,
            `${s.wfoRate}%`,
          ].join(",")
        );
      }

      return new NextResponse(lines.join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="payroll-export-${month}.csv"`,
        },
      });
    }

    // effort_rollup
    const rows = await Promise.all(
      users.map(async (u) => {
        const { activeRange } = await getComputedTimeline(u.id, {
          month,
          mode: "cycle",
        });
        const wlStats = await db
          .prepare(
            `SELECT
               COUNT(*) AS entry_count,
               COALESCE(SUM(minutes), 0) AS total_minutes,
               COALESCE(SUM(CASE WHEN jira_worklog_id IS NOT NULL AND jira_worklog_id != '' THEN minutes ELSE 0 END), 0) AS jira_minutes
             FROM worklog_entries
             WHERE user_id = ? AND date >= ? AND date <= ?`
          )
          .get<{
            entry_count: number;
            total_minutes: number;
            jira_minutes: number;
          }>(u.id, activeRange.startDate, activeRange.endDate);

        return {
          userId: u.id,
          name: u.name || u.email,
          email: u.email,
          deptName: u.dept_name || "General",
          entryCount: wlStats?.entry_count ?? 0,
          totalMinutes: wlStats?.total_minutes ?? 0,
          jiraMinutes: wlStats?.jira_minutes ?? 0,
        };
      })
    );
    return NextResponse.json({ month, rows });
  }

  const [cycleLocks, delegations, inviteCodes] = await Promise.all([
    db.prepare("SELECT * FROM cycle_locks ORDER BY locked_at DESC").all(),
    db
      .prepare(
        `SELECT del.*, uf.email AS from_email, ut.email AS to_email
         FROM delegations del
         LEFT JOIN users uf ON uf.id = del.from_user_id
         LEFT JOIN users ut ON ut.id = del.to_user_id
         ORDER BY del.id DESC`
      )
      .all(),
    db.prepare("SELECT * FROM invite_codes ORDER BY created_at DESC").all(),
  ]);

  return NextResponse.json({ cycleLocks, delegations, inviteCodes });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await getUserAccessContext(user.userId, user.email);
  const db = await getDb();
  const now = new Date().toISOString();

  try {
    const body = await request.json();

    if (body.mode === "redeem_invite") {
      const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
      if (!code) {
        return NextResponse.json({ error: "Invite code is required" }, { status: 400 });
      }
      const inv = await db
        .prepare("SELECT * FROM invite_codes WHERE code = ?")
        .get<{
          code: string;
          org_id: string;
          dept_id: string;
          role: string;
          max_uses: number;
          uses: number;
          expires_at: string;
        }>(code);

      if (!inv) {
        return NextResponse.json({ error: "Invalid invite code" }, { status: 404 });
      }
      if (inv.max_uses > 0 && inv.uses >= inv.max_uses) {
        return NextResponse.json({ error: "Invite code usage limit reached" }, { status: 400 });
      }
      if (inv.expires_at && inv.expires_at < now.slice(0, 10)) {
        return NextResponse.json({ error: "Invite code expired" }, { status: 400 });
      }

      await db.batch([
        {
          sql: "UPDATE invite_codes SET uses = uses + 1 WHERE code = ?",
          args: [code],
        },
        {
          sql: "UPDATE users SET org_id = ?, dept_id = ?, role = ? WHERE id = ?",
          args: [inv.org_id, inv.dept_id || null, inv.role || "member", user.userId],
        },
      ]);

      return NextResponse.json({
        ok: true,
        orgId: inv.org_id,
        deptId: inv.dept_id || null,
      });
    }

    if (!access.permissions["admin.access"]) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (body.mode === "lock_cycle") {
      const orgId = typeof body.orgId === "string" ? body.orgId.trim() : "";
      const deptId = typeof body.deptId === "string" ? body.deptId.trim() : "";
      const cycleKey = typeof body.cycleKey === "string" ? body.cycleKey.trim() : "";
      if (!orgId || !/^\d{4}-\d{2}$/.test(cycleKey)) {
        return NextResponse.json(
          { error: "orgId and YYYY-MM cycleKey are required" },
          { status: 400 }
        );
      }
      await db
        .prepare(
          "INSERT INTO cycle_locks (org_id, dept_id, cycle_key, locked_by, locked_at) VALUES (?, ?, ?, ?, ?)"
        )
        .run(orgId, deptId, cycleKey, user.email, now);
      await recordAdminAudit({
        actorUserId: user.userId,
        actorEmail: user.email,
        targetType: "cycle_lock",
        targetId: cycleKey,
        action: "lock_cycle",
        details: `Locked cycle ${cycleKey} (org=${orgId}${deptId ? `, dept=${deptId}` : ""})`,
      });
      await emitOrgWebhook(orgId, "cycle.closed", { cycleKey, deptId });
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "unlock_cycle") {
      const id = Number(body.id);
      if (!Number.isFinite(id)) {
        return NextResponse.json({ error: "Invalid id" }, { status: 400 });
      }
      await db.prepare("DELETE FROM cycle_locks WHERE id = ?").run(id);
      await recordAdminAudit({
        actorUserId: user.userId,
        actorEmail: user.email,
        targetType: "cycle_lock",
        targetId: String(id),
        action: "unlock_cycle",
        details: `Unlocked cycle lock #${id}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "add_delegation") {
      const orgId = typeof body.orgId === "string" ? body.orgId.trim() : "";
      const deptId = typeof body.deptId === "string" ? body.deptId.trim() : "";
      const fromUserId = typeof body.fromUserId === "string" ? body.fromUserId : "";
      const toUserId = typeof body.toUserId === "string" ? body.toUserId : "";
      const startDate = typeof body.startDate === "string" ? body.startDate : "";
      const endDate = typeof body.endDate === "string" ? body.endDate : "";
      if (!orgId || !fromUserId || !toUserId || !startDate || !endDate) {
        return NextResponse.json({ error: "All delegation fields are required" }, { status: 400 });
      }
      await db
        .prepare(
          "INSERT INTO delegations (org_id, dept_id, from_user_id, to_user_id, start_date, end_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
        )
        .run(orgId, deptId, fromUserId, toUserId, startDate, endDate, now);
      await recordAdminAudit({
        actorUserId: user.userId,
        actorEmail: user.email,
        targetType: "delegation",
        targetId: toUserId,
        action: "add_delegation",
        details: `Delegated ${fromUserId} -> ${toUserId} (${startDate} to ${endDate})`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "delete_delegation") {
      await db.prepare("DELETE FROM delegations WHERE id = ?").run(Number(body.id));
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "create_invite") {
      const orgId = typeof body.orgId === "string" ? body.orgId.trim() : "";
      const deptId = typeof body.deptId === "string" ? body.deptId.trim() : "";
      const role = typeof body.role === "string" ? body.role : "member";
      if (!orgId) {
        return NextResponse.json({ error: "orgId is required" }, { status: 400 });
      }
      const code = crypto.randomBytes(4).toString("hex").toUpperCase();
      await db
        .prepare(
          "INSERT INTO invite_codes (code, org_id, dept_id, role, created_by, max_uses, uses, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, '', ?)"
        )
        .run(code, orgId, deptId, role, user.email, Number(body.maxUses) || 0, now);
      return NextResponse.json({ ok: true, code });
    }

    if (body.mode === "delete_invite") {
      await db
        .prepare("DELETE FROM invite_codes WHERE code = ?")
        .run(String(body.code || ""));
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported mode" }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to execute governance action";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
