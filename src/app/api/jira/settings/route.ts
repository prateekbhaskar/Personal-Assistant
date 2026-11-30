import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  getJiraConfig,
  saveJiraConfig,
  testJiraConnection,
} from "@/lib/jira";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const cfg = await getJiraConfig(user.userId);
  return NextResponse.json({
    baseUrl: cfg.baseUrl,
    email: cfg.email,
    defaultProjectKey: cfg.defaultProjectKey,
    hasToken: Boolean(cfg.apiToken),
    maskedToken: cfg.apiToken
      ? `${cfg.apiToken.slice(0, 4)}••••${cfg.apiToken.slice(-4)}`
      : "",
  });
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const updated = await saveJiraConfig(sessionUser.userId, {
      baseUrl: body.baseUrl,
      email: body.email,
      apiToken: body.apiToken,
      defaultProjectKey: body.defaultProjectKey,
    });

    let user: { displayName: string; emailAddress?: string } | null = null;
    if (body.test) {
      const me = await testJiraConnection(updated);
      await saveJiraConfig(sessionUser.userId, {
        currentUserDisplayName: me.displayName,
      });
      user = {
        displayName: me.displayName,
        emailAddress: me.emailAddress,
      };
    }

    return NextResponse.json({
      ok: true,
      user,
      baseUrl: updated.baseUrl,
      email: updated.email,
      defaultProjectKey: updated.defaultProjectKey,
      hasToken: Boolean(updated.apiToken),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save Jira settings";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
