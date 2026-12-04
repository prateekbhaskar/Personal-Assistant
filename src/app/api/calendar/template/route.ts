import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { formatIsoDate, MonthMode } from "@/lib/calendar";
import { getComputedTimeline } from "@/lib/calendar-repo";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const month = searchParams.get("month") || formatIsoDate(new Date()).slice(0, 7);
  const mode: MonthMode =
    searchParams.get("mode") === "cycle" ? "cycle" : "calendar";

  const { days, activeRange } = await getComputedTimeline(user.userId, {
    month,
    mode,
  });
  const rangeDays = days.filter(
    (d) => d.date >= activeRange.startDate && d.date <= activeRange.endDate
  );

  const headers = [
    "Date",
    "Day",
    "Status",
    "CompOffSourceDate",
    "InTime",
    "OutTime",
    "EarlyCheckout",
    "LateCheckin",
    "CreditOverride",
    "Note",
  ];
  const rows = rangeDays.map((d) =>
    [
      d.date,
      d.dayName,
      d.status,
      d.compOffSourceDate || "",
      d.checkIn || "",
      d.checkOut || "",
      d.earlyCheckout ? "TRUE" : "FALSE",
      d.lateCheckin ? "TRUE" : "FALSE",
      d.creditOverride !== null && d.creditOverride !== undefined
        ? d.creditOverride
        : "",
      `"${(d.note || "").replace(/"/g, '""')}"`,
    ].join(",")
  );

  const csv = [headers.join(","), ...rows].join("\n");
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="attendance-template-${mode}-${month}.csv"`,
    },
  });
}
