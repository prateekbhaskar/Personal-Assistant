import { NextResponse } from "next/server";
import { getSessionUser, isGoogleAuthConfigured } from "@/lib/auth";
import { getUserAccessContext } from "@/lib/org";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({
      user: null,
      access: null,
      googleConfigured: isGoogleAuthConfigured(),
    });
  }
  const access = await getUserAccessContext(user.userId, user.email);
  return NextResponse.json({
    user,
    access,
    googleConfigured: isGoogleAuthConfigured(),
  });
}
