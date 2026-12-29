import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { saveCalendarSettings } from "@/lib/calendar-repo";
import { CalendarSettings } from "@/lib/calendar";
import { saveJiraConfig } from "@/lib/jira";
import { getOrgDeptRuleBundle, getUserAccessContext } from "@/lib/org";
import { logActivity } from "@/lib/activity";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const orgId =
      typeof body.orgId === "string" && body.orgId.trim()
        ? body.orgId.trim()
        : null;
    const deptId =
      typeof body.deptId === "string" && body.deptId.trim()
        ? body.deptId.trim()
        : null;

    const db = await getDb();
    await db
      .prepare(
        "UPDATE users SET org_id = ?, dept_id = ?, onboarding_completed = 1 WHERE id = ?"
      )
      .run(orgId, deptId, user.userId);

    const settingsPayload = (body.settings ?? {}) as Partial<CalendarSettings>;
    const bundle =
      orgId || deptId
        ? await getOrgDeptRuleBundle(orgId, deptId)
        : { mergedOrgDeptSettings: {} as Partial<CalendarSettings> };

    const mergedInitial: Partial<CalendarSettings> = {
      ...bundle.mergedOrgDeptSettings,
      ...settingsPayload,
    };

    const savedSettings = await saveCalendarSettings(user.userId, mergedInitial);

    if (
      body.jira &&
      typeof body.jira.baseUrl === "string" &&
      body.jira.baseUrl.trim() &&
      typeof body.jira.email === "string" &&
      body.jira.email.trim() &&
      typeof body.jira.apiToken === "string" &&
      body.jira.apiToken.trim()
    ) {
      await saveJiraConfig(user.userId, {
        baseUrl: body.jira.baseUrl.trim(),
        email: body.jira.email.trim(),
        apiToken: body.jira.apiToken.trim(),
        defaultProjectKey:
          typeof body.jira.defaultProjectKey === "string"
            ? body.jira.defaultProjectKey.trim()
            : "",
      });
    }

    await logActivity(
      user.userId,
      "attendance",
      orgId
        ? `Completed onboarding (Org: ${orgId}${deptId ? `, Dept: ${deptId}` : ""})`
        : "Completed onboarding in Personal Mode"
    );

    const access = await getUserAccessContext(user.userId, user.email);
    return NextResponse.json({ ok: true, settings: savedSettings, access });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to complete onboarding";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
