import { NextResponse } from "next/server";
import { getRecentActivity } from "@/lib/activity";
import { getSessionUser } from "@/lib/auth";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const entries = await getRecentActivity(user.userId, 60);
  return NextResponse.json({ entries });
}
