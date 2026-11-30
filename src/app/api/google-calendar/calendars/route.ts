import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { listGoogleCalendars } from "@/lib/google-calendar";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const calendars = await listGoogleCalendars(user.userId);
  return NextResponse.json({ calendars });
}
