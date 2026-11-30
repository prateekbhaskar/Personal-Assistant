import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { disconnectGoogleCalendar } from "@/lib/google-calendar";

export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await disconnectGoogleCalendar(user.userId);
  return NextResponse.json({ ok: true });
}
