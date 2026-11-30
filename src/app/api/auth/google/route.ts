import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isGoogleAuthConfigured, OAUTH_STATE_COOKIE_NAME } from "@/lib/auth";
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/google-calendar";

export async function GET(request: NextRequest) {
  if (!isGoogleAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/?auth_error=missing_google_env", request.url)
    );
  }

  const state = crypto.randomBytes(24).toString("hex");
  const redirectUri = `${request.nextUrl.origin}/api/auth/callback/google`;
  const forceConsent = request.nextUrl.searchParams.get("consent") === "1";

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: ["openid", "email", "profile", ...GOOGLE_CALENDAR_SCOPES].join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: forceConsent ? "consent select_account" : "select_account",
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
