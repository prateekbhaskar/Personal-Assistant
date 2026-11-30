import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  getSessionUser,
  isGoogleAuthConfigured,
  OAUTH_STATE_COOKIE_NAME,
} from "@/lib/auth";
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/google-calendar";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.redirect(new URL("/api/auth/google?consent=1", request.url));
  }
  if (!isGoogleAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/?auth_error=missing_google_env", request.url)
    );
  }

  const state = crypto.randomBytes(24).toString("hex");
  const redirectUri = `${request.nextUrl.origin}/api/auth/callback/google`;

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: ["openid", "email", "profile", ...GOOGLE_CALENDAR_SCOPES].join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent select_account",
    login_hint: user.email,
    state,
  });

  const res = NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
  res.cookies.set(OAUTH_STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
