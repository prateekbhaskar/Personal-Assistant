import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  getGoogleCalendarStatus,
  verifyGoogleCalendarConnection,
} from "@/lib/google-calendar";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const status = await getGoogleCalendarStatus(user.userId);
  const verify = request.nextUrl.searchParams.get("verify") === "1";
  if (!verify || !status.connected) {
    return NextResponse.json(status);
  }

  const check = await verifyGoogleCalendarConnection(user.userId);
  return NextResponse.json({
    ...status,
    ...check,
  });
}
