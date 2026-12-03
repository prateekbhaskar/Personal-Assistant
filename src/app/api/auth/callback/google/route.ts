import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  isGoogleAuthConfigured,
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  upsertGoogleUserAndMigrateLegacy,
} from "@/lib/auth";
import {
  hasCalendarScope,
  saveGoogleCalendarTokens,
} from "@/lib/google-calendar";

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const error = request.nextUrl.searchParams.get("error");

  if (error) {
    return NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent(error)}`, origin)
    );
  }
  if (!isGoogleAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/?auth_error=missing_google_env", origin)
    );
  }

  const savedState = request.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;
  if (!code || !state || !savedState || state !== savedState) {
    return NextResponse.redirect(
      new URL("/?auth_error=invalid_state", origin)
    );
  }

  try {
    const redirectUri = `${origin}/api/auth/callback/google`;
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
        client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return NextResponse.redirect(
        new URL("/?auth_error=token_exchange_failed", origin)
      );
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!tokenJson.access_token) {
      return NextResponse.redirect(
        new URL("/?auth_error=no_access_token", origin)
      );
    }

    const userRes = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      }
    );
    if (!userRes.ok) {
      return NextResponse.redirect(
        new URL("/?auth_error=userinfo_failed", origin)
      );
    }

    const profile = (await userRes.json()) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
    };
    if (!profile.sub || !profile.email) {
      return NextResponse.redirect(
        new URL("/?auth_error=incomplete_profile", origin)
      );
    }

    const sessionUser = {
      userId: profile.sub,
      email: profile.email,
      name: profile.name || profile.email,
      picture: profile.picture || "",
    };

    await upsertGoogleUserAndMigrateLegacy(sessionUser);
    if (hasCalendarScope(tokenJson.scope)) {
      await saveGoogleCalendarTokens(sessionUser.userId, {
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token,
        expiresIn: tokenJson.expires_in,
        scope: tokenJson.scope,
      });
    }
    const sessionToken = await createSessionToken(sessionUser);

    const res = NextResponse.redirect(new URL("/", origin));
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    res.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      secure: process.env.NODE_ENV === "production",
    });
    return res;
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    const detail =
      err instanceof Error ? err.message.slice(0, 140) : "Unknown error";
    const errUrl = new URL("/", origin);
    errUrl.searchParams.set("auth_error", "callback_exception");
    errUrl.searchParams.set("auth_detail", detail);
    return NextResponse.redirect(errUrl);
  }
}
