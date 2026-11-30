import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { formatIsoDate } from "@/lib/calendar";
import { listGoogleHolidays } from "@/lib/google-calendar";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = formatIsoDate(new Date());
  const startDate = request.nextUrl.searchParams.get("startDate") || today;
  const endDate = request.nextUrl.searchParams.get("endDate") || today;

  const result = await listGoogleHolidays(user.userId, { startDate, endDate });
  return NextResponse.json(result);
}
