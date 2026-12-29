import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getComputedTimeline } from "@/lib/calendar-repo";
import {
  buildCalendarTimeline,
  CalendarSettings,
  formatIsoDate,
  summarizeDays,
} from "@/lib/calendar";
import { getUserAccessContext, parseJsonSafe, recordAdminAudit } from "@/lib/org";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await getUserAccessContext(user.userId, user.email);
  const orgId = request.nextUrl.searchParams.get("orgId") || access.orgId || "";
  const db = await getDb();

  const [webhooks, policies, leaveTypes, allowanceRule, orgRow] =
    await Promise.all([
      orgId && access.permissions["admin.access"]
        ? db
            .prepare("SELECT * FROM webhooks WHERE org_id = ? ORDER BY id DESC")
            .all(orgId)
        : Promise.resolve([]),
      orgId
        ? db
            .prepare(
              "SELECT * FROM org_policies WHERE org_id = ? ORDER BY updated_at DESC"
            )
            .all(orgId)
        : Promise.resolve([]),
      orgId
        ? db
            .prepare(
              "SELECT * FROM custom_leave_types WHERE org_id = ? ORDER BY name ASC"
            )
            .all(orgId)
        : Promise.resolve([]),
      orgId
        ? db
            .prepare("SELECT * FROM allowance_rules WHERE org_id = ?")
            .get(orgId)
        : Promise.resolve(null),
      orgId
        ? db
            .prepare(
              "SELECT logo_url, brand_color FROM organizations WHERE id = ?"
            )
            .get<{ logo_url: string; brand_color: string }>(orgId)
        : Promise.resolve(null),
    ]);

  return NextResponse.json({
    orgId,
    webhooks: webhooks.map((w: Record<string, unknown>) => ({
      ...w,
      events: parseJsonSafe<string[]>(String(w.events_json ?? "[]"), []),
    })),
    policies,
    leaveTypes,
    allowanceRule,
    branding: orgRow
      ? { logoUrl: orgRow.logo_url, brandColor: orgRow.brand_color }
      : { logoUrl: "", brandColor: "" },
  });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await getUserAccessContext(user.userId, user.email);
  if (!access.permissions["admin.access"]) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = await getDb();
  const now = new Date().toISOString();

  try {
    const body = await request.json();
    const orgId =
      typeof body.orgId === "string" && body.orgId.trim()
        ? body.orgId.trim()
        : access.orgId || "";

    if (body.mode === "simulate_rules") {
      const todayIso = formatIsoDate(new Date());
      const { settings, days, activeRange } = await getComputedTimeline(
        user.userId,
        { month: todayIso.slice(0, 7), mode: "cycle" }
      );
      const proposed: CalendarSettings = {
        ...settings,
        ...(body.proposedSettings ?? {}),
      };
      const periodBefore = days.filter(
        (d) => d.date >= activeRange.startDate && d.date <= activeRange.endDate
      );
      const simTimeline = buildCalendarTimeline(
        [],
        proposed,
        activeRange.startDate,
        activeRange.endDate
      );
      const beforeSummary = summarizeDays("Current", periodBefore);
      const afterSummary = summarizeDays("Simulated", simTimeline);
      return NextResponse.json({
        ok: true,
        before: beforeSummary,
        after: afterSummary,
      });
    }

    if (!orgId) {
      return NextResponse.json({ error: "orgId is required" }, { status: 400 });
    }

    if (body.mode === "save_webhook") {
      const url = typeof body.url === "string" ? body.url.trim() : "";
      if (!url) {
        return NextResponse.json({ error: "Webhook URL is required" }, { status: 400 });
      }
      await db
        .prepare(
          "INSERT INTO webhooks (org_id, url, secret, events_json, active, created_at) VALUES (?, ?, ?, ?, 1, ?)"
        )
        .run(
          orgId,
          url,
          typeof body.secret === "string" ? body.secret.trim() : "",
          JSON.stringify(Array.isArray(body.events) ? body.events : ["*"]),
          now
        );
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "delete_webhook") {
      await db.prepare("DELETE FROM webhooks WHERE id = ?").run(Number(body.id));
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "save_policy") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const contentMd =
        typeof body.contentMd === "string" ? body.contentMd : "";
      if (!title) {
        return NextResponse.json({ error: "Policy title is required" }, { status: 400 });
      }
      await db
        .prepare(
          "INSERT INTO org_policies (org_id, dept_id, title, content_md, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .run(
          orgId,
          typeof body.deptId === "string" ? body.deptId : "",
          title,
          contentMd,
          user.email,
          now
        );
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "delete_policy") {
      await db
        .prepare("DELETE FROM org_policies WHERE id = ?")
        .run(Number(body.id));
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "save_leave_type") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) {
        return NextResponse.json({ error: "Leave type name is required" }, { status: 400 });
      }
      await db
        .prepare(
          "INSERT INTO custom_leave_types (org_id, name, annual_quota, carry_forward_cap, created_at) VALUES (?, ?, ?, ?, ?)"
        )
        .run(
          orgId,
          name,
          Number(body.annualQuota) || 0,
          Number(body.carryForwardCap) || 0,
          now
        );
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "delete_leave_type") {
      await db
        .prepare("DELETE FROM custom_leave_types WHERE id = ?")
        .run(Number(body.id));
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "save_allowance") {
      await db
        .prepare(
          `INSERT INTO allowance_rules (org_id, wfo_daily_rate, wfh_monthly_stipend, currency, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(org_id) DO UPDATE SET
             wfo_daily_rate = excluded.wfo_daily_rate,
             wfh_monthly_stipend = excluded.wfh_monthly_stipend,
             currency = excluded.currency,
             updated_at = excluded.updated_at`
        )
        .run(
          orgId,
          Number(body.wfoDailyRate) || 0,
          Number(body.wfhMonthlyStipend) || 0,
          typeof body.currency === "string" && body.currency.trim()
            ? body.currency.trim().toUpperCase()
            : "INR",
          now
        );
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "save_branding") {
      await db
        .prepare(
          "UPDATE organizations SET logo_url = ?, brand_color = ?, updated_at = ? WHERE id = ?"
        )
        .run(
          typeof body.logoUrl === "string" ? body.logoUrl.trim() : "",
          typeof body.brandColor === "string" ? body.brandColor.trim() : "",
          now,
          orgId
        );
      return NextResponse.json({ ok: true });
    }

    if (body.mode === "offboard_user") {
      const targetUserId =
        typeof body.targetUserId === "string" ? body.targetUserId : "";
      if (!targetUserId) {
        return NextResponse.json({ error: "targetUserId is required" }, { status: 400 });
      }
      await db
        .prepare("UPDATE users SET offboarded = 1, role = 'member' WHERE id = ?")
        .run(targetUserId);
      await recordAdminAudit({
        actorUserId: user.userId,
        actorEmail: user.email,
        targetType: "user",
        targetId: targetUserId,
        action: "offboard_user",
        details: `Offboarded user ${targetUserId}`,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported mode" }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Enterprise action failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
