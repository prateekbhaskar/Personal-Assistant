import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  getCalendarSettings,
  saveCalendarSettings,
} from "@/lib/calendar-repo";
import {
  buildSettingsComparison,
  getOrgDeptRuleBundle,
  getUserAccessContext,
} from "@/lib/org";
import { logActivity } from "@/lib/activity";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const mode = body.mode === "apply" ? "apply" : "preview";
    const orgId =
      typeof body.orgId === "string" && body.orgId.trim()
        ? body.orgId.trim()
        : null;
    const deptId =
      typeof body.deptId === "string" && body.deptId.trim()
        ? body.deptId.trim()
        : null;

    const currentSettings = await getCalendarSettings(user.userId);

    if (mode === "preview") {
      const comparison = await buildSettingsComparison(
        currentSettings,
        orgId,
        deptId
      );
      return NextResponse.json({
        ok: true,
        ...comparison,
      });
    }

    const applyOrgConfig = Boolean(body.applyOrgConfig);
    const preserveOpeningBalance = body.preserveOpeningBalance !== false;

    const db = await getDb();
    await db
      .prepare(
        "UPDATE users SET org_id = ?, dept_id = ?, policy_ack_at = ? WHERE id = ?"
      )
      .run(orgId, deptId, new Date().toISOString(), user.userId);

    let nextSettings = await getCalendarSettings(user.userId);
    if (applyOrgConfig && (orgId || deptId)) {
      const bundle = await getOrgDeptRuleBundle(orgId, deptId);
      const patch = { ...bundle.mergedOrgDeptSettings };
      if (preserveOpeningBalance) {
        patch.openingBalance = currentSettings.openingBalance;
      }
      nextSettings = await saveCalendarSettings(user.userId, patch);
    }

    await logActivity(
      user.userId,
      "attendance",
      orgId
        ? `Joined/switched organization (${orgId}${
            deptId ? ` / ${deptId}` : ""
          }, ${applyOrgConfig ? "applied org config" : "kept personal config"})`
        : "Switched to Personal Mode (no organization)"
    );

    const access = await getUserAccessContext(user.userId, user.email);
    return NextResponse.json({
      ok: true,
      settings: nextSettings,
      access,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to switch organization";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
