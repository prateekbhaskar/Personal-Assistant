import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getComputedTimeline } from "@/lib/calendar-repo";
import { addDays, formatIsoDate } from "@/lib/calendar";
import { getUserAccessContext } from "@/lib/org";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await getUserAccessContext(user.userId, user.email);
  if (!access.orgId) {
    return NextResponse.json({
      orgId: null,
      today: formatIsoDate(new Date()),
      dates: [],
      members: [],
    });
  }

  const db = await getDb();
  const deptFilter = request.nextUrl.searchParams.get("deptId") || "";
  const format = request.nextUrl.searchParams.get("format");

  const todayIso = formatIsoDate(new Date());
  const weekEnd = addDays(todayIso, 4);
  const dates = [0, 1, 2, 3, 4].map((offset) => addDays(todayIso, offset));

  const membersRaw = await db
    .prepare(
      `SELECT u.id, u.name, u.email, u.dept_id, d.name AS dept_name
       FROM users u
       LEFT JOIN departments d ON d.id = u.dept_id
       WHERE u.org_id = ? ${deptFilter ? "AND u.dept_id = ?" : ""}
       ORDER BY u.name ASC, u.email ASC`
    )
    .all<{
      id: string;
      name: string;
      email: string;
      dept_id: string | null;
      dept_name: string | null;
    }>(...(deptFilter ? [access.orgId, deptFilter] : [access.orgId]));

  if (format === "ics") {
    const endIcs = addDays(todayIso, 60);
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Personal Assistant//Team Leave Calendar//EN",
      "CALSCALE:GREGORIAN",
      `X-WR-CALNAME:${access.orgName || "Team"} Leaves & Holidays`,
    ];

    const holidays = await db
      .prepare(
        "SELECT id, date, name FROM org_holidays WHERE org_id = ? AND date >= ? AND date <= ?"
      )
      .all<{ id: number; date: string; name: string }>(
        access.orgId,
        addDays(todayIso, -14),
        endIcs
      );
    for (const h of holidays) {
      const d = h.date.replace(/-/g, "");
      const nextD = addDays(h.date, 1).replace(/-/g, "");
      lines.push(
        "BEGIN:VEVENT",
        `UID:holiday-${h.id}@personal-assistant`,
        `DTSTART;VALUE=DATE:${d}`,
        `DTEND;VALUE=DATE:${nextD}`,
        `SUMMARY:Holiday: ${h.name}`,
        "END:VEVENT"
      );
    }

    const leaves = await db
      .prepare(
        `SELECT lr.id, lr.start_date, lr.end_date, lr.status_type, u.name, u.email
         FROM leave_requests lr
         JOIN users u ON u.id = lr.user_id
         WHERE lr.org_id = ? AND lr.approval_status = 'approved' AND lr.end_date >= ?`
      )
      .all<{
        id: number;
        start_date: string;
        end_date: string;
        status_type: string;
        name: string;
        email: string;
      }>(access.orgId, addDays(todayIso, -14));

    for (const lv of leaves) {
      const d1 = lv.start_date.replace(/-/g, "");
      const d2 = addDays(lv.end_date, 1).replace(/-/g, "");
      lines.push(
        "BEGIN:VEVENT",
        `UID:leave-${lv.id}@personal-assistant`,
        `DTSTART;VALUE=DATE:${d1}`,
        `DTEND;VALUE=DATE:${d2}`,
        `SUMMARY:${lv.name || lv.email} (${lv.status_type})`,
        "END:VEVENT"
      );
    }

    lines.push("END:VCALENDAR");
    return new NextResponse(lines.join("\r\n"), {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="team-availability.ics"',
      },
    });
  }

  const members = await Promise.all(
    membersRaw.map(async (m) => {
      const { days } = await getComputedTimeline(m.id, {
        month: todayIso.slice(0, 7),
        mode: "calendar",
        endMonth: weekEnd.slice(0, 7),
      });
      const byDate = new Map(days.map((d) => [d.date, d.status]));
      const statuses: Record<string, string> = {};
      for (const d of dates) {
        statuses[d] = byDate.get(d) ?? "WFO";
      }
      return {
        id: m.id,
        name: m.name || m.email,
        email: m.email,
        deptId: m.dept_id,
        deptName: m.dept_name || "General",
        todayStatus: statuses[todayIso] ?? "WFO",
        statuses,
      };
    })
  );

  return NextResponse.json({
    orgId: access.orgId,
    orgName: access.orgName,
    today: todayIso,
    dates,
    members,
  });
}
