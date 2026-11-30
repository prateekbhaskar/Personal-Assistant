import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  getCachedJiraWorklogs,
  getJiraConfig,
  syncMyJiraWorklogs,
} from "@/lib/jira";

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get("startDate") ?? undefined;
    const endDate = searchParams.get("endDate") ?? undefined;
    const shouldSync = searchParams.get("sync") === "true";

    const cfg = await getJiraConfig(user.userId);
    const configured = Boolean(cfg.email && cfg.apiToken);

    let syncedCount: number | null = null;
    if (shouldSync && startDate && endDate) {
      if (!configured) {
        return NextResponse.json(
          { error: "Jira is not configured yet" },
          { status: 400 }
        );
      }
      const synced = await syncMyJiraWorklogs({
        userId: user.userId,
        config: cfg,
        startDate,
        endDate,
      });
      syncedCount = synced.length;
    }

    const worklogs = await getCachedJiraWorklogs(
      user.userId,
      startDate,
      endDate
    );
    return NextResponse.json({
      configured,
      baseUrl: cfg.baseUrl,
      syncedCount,
      worklogs,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load Jira worklogs";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
