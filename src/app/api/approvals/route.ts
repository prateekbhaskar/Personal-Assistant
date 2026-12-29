import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { bulkUpsertCalendarRange } from "@/lib/calendar-repo";
import { CalendarStatus, diffDays } from "@/lib/calendar";
import { getUserAccessContext } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { emitOrgWebhook } from "@/lib/webhooks";

const REQUESTABLE_STATUSES = new Set<CalendarStatus>(["Leave", "WFH", "HD", "CO-"]);

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await getUserAccessContext(user.userId, user.email);
  const db = await getDb();

  const myRequests = await db
    .prepare(
      `SELECT id, start_date, end_date, status_type, reason, handover_note,
              approval_status, escalation_level, reviewer_note, reviewed_at, created_at
       FROM leave_requests
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 50`
    )
    .all(user.userId);

  const canApprove =
    access.role === "super_admin" ||
    access.role === "org_admin" ||
    access.role === "dept_manager" ||
    access.hasActiveDelegation;

  let pendingForMe: Array<Record<string, unknown>> = [];
  if (canApprove) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const activeDelegations = await db
      .prepare(
        "SELECT org_id, dept_id FROM delegations WHERE to_user_id = ? AND start_date <= ? AND end_date >= ?"
      )
      .all<{ org_id: string; dept_id: string }>(user.userId, todayIso, todayIso);

    const allPending = await db
      .prepare(
        `SELECT lr.*, u.name AS user_name, u.email AS user_email, d.name AS dept_name
         FROM leave_requests lr
         JOIN users u ON u.id = lr.user_id
         LEFT JOIN departments d ON d.id = lr.dept_id
         WHERE lr.approval_status = 'pending'
         ORDER BY lr.id DESC`
      )
      .all<Record<string, unknown>>();

    pendingForMe = allPending.filter((r) => {
      if (r.user_id === user.userId) return false;
      if (access.role === "super_admin") return true;
      if (access.role === "org_admin" && r.org_id === access.orgId) return true;
      if (
        access.role === "dept_manager" &&
        r.org_id === access.orgId &&
        (!access.deptId || r.dept_id === access.deptId) &&
        Number(r.escalation_level) <= 1
      ) {
        return true;
      }
      return activeDelegations.some(
        (del) =>
          del.org_id === r.org_id && (!del.dept_id || del.dept_id === r.dept_id)
      );
    });
  }

  return NextResponse.json({
    canApprove,
    myRequests,
    pendingForMe,
  });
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

    if (body.mode === "review") {
      const id = Number(body.id);
      const action = body.action === "approve" ? "approved" : "rejected";
      const reviewerNote =
        typeof body.reviewerNote === "string" ? body.reviewerNote.trim() : "";
      if (!Number.isFinite(id)) {
        return NextResponse.json({ error: "Invalid request id" }, { status: 400 });
      }

      const reqRow = await db
        .prepare("SELECT * FROM leave_requests WHERE id = ?")
        .get<{
          id: number;
          user_id: string;
          start_date: string;
          end_date: string;
          status_type: CalendarStatus;
          escalation_level: number;
        }>(id);

      if (!reqRow) {
        return NextResponse.json({ error: "Request not found" }, { status: 404 });
      }

      const canApprove =
        access.role === "super_admin" ||
        access.role === "org_admin" ||
        (access.role === "dept_manager" && reqRow.escalation_level <= 1) ||
        access.hasActiveDelegation;
      if (!canApprove) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      await db
        .prepare(
          `UPDATE leave_requests
           SET approval_status = ?, reviewer_id = ?, reviewer_note = ?, reviewed_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(action, user.userId, reviewerNote, now, now, id);

      if (action === "approved") {
        await bulkUpsertCalendarRange({
          userId: reqRow.user_id,
          startDate: reqRow.start_date,
          endDate: reqRow.end_date,
          status: reqRow.status_type,
          note: `Approved (${reqRow.status_type})`,
          skipWeekends: true,
        });
      }

      await logActivity(
        user.userId,
        "attendance",
        `${action === "approved" ? "Approved" : "Rejected"} ${reqRow.status_type} request #${id}`
      );
      return NextResponse.json({ ok: true });
    }

    // Submit new request
    const startDate = typeof body.startDate === "string" ? body.startDate : "";
    const endDate = typeof body.endDate === "string" ? body.endDate : startDate;
    const statusType = body.statusType as CalendarStatus;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const handoverNote =
      typeof body.handoverNote === "string" ? body.handoverNote.trim() : "";

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      endDate < startDate ||
      !REQUESTABLE_STATUSES.has(statusType)
    ) {
      return NextResponse.json(
        { error: "Invalid dates or request type" },
        { status: 400 }
      );
    }

    const spanDays = diffDays(startDate, endDate) + 1;
    const escalationLevel = spanDays > 2 ? 2 : 1;

    const res = await db
      .prepare(
        `INSERT INTO leave_requests
           (user_id, org_id, dept_id, start_date, end_date, status_type, reason, handover_note, approval_status, escalation_level, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
      )
      .run(
        user.userId,
        access.orgId ?? "",
        access.deptId ?? "",
        startDate,
        endDate,
        statusType,
        reason,
        handoverNote,
        escalationLevel,
        now,
        now
      );

    await logActivity(
      user.userId,
      "attendance",
      `Submitted ${statusType} request (${startDate} to ${endDate})`
    );
    await emitOrgWebhook(access.orgId, "leave.requested", {
      requestId: Number(res.lastInsertRowid),
      userId: user.userId,
      email: user.email,
      startDate,
      endDate,
      statusType,
    });

    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to process approval request";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
