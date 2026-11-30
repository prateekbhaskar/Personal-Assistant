import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  getJiraConfig,
  getJiraIssueDetails,
  updateJiraIssue,
} from "@/lib/jira";

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const key = searchParams.get("key")?.trim();
    if (!key) {
      return NextResponse.json(
        { error: "key query param is required" },
        { status: 400 }
      );
    }
    const cfg = await getJiraConfig(user.userId);
    if (!cfg.email || !cfg.apiToken) {
      return NextResponse.json(
        { error: "Jira is not connected yet. Configure it in the Jira tab." },
        { status: 400 }
      );
    }
    const issue = await getJiraIssueDetails({
      userId: user.userId,
      config: cfg,
      ticketKey: key,
    });
    return NextResponse.json({ issue });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load Jira ticket";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const ticketKey = String(body.ticketKey || "").trim();
    if (!ticketKey) {
      return NextResponse.json(
        { error: "ticketKey is required" },
        { status: 400 }
      );
    }
    const cfg = await getJiraConfig(user.userId);
    const issue = await updateJiraIssue({
      userId: user.userId,
      config: cfg,
      ticketKey,
      summary: body.summary !== undefined ? String(body.summary) : undefined,
      description:
        body.description !== undefined ? String(body.description) : undefined,
      priorityName:
        body.priorityName !== undefined ? String(body.priorityName) : undefined,
      assigneeAccountId:
        body.assigneeAccountId !== undefined
          ? body.assigneeAccountId
            ? String(body.assigneeAccountId)
            : null
          : undefined,
      labels: Array.isArray(body.labels)
        ? body.labels.map((l: unknown) => String(l).trim()).filter(Boolean)
        : undefined,
      originalEstimate:
        body.originalEstimate !== undefined
          ? String(body.originalEstimate).trim()
          : undefined,
      startDate:
        body.startDate !== undefined
          ? body.startDate
            ? String(body.startDate).trim()
            : null
          : undefined,
      dueDate:
        body.dueDate !== undefined
          ? body.dueDate
            ? String(body.dueDate).trim()
            : null
          : undefined,
      transitionId:
        body.transitionId !== undefined ? String(body.transitionId) : undefined,
      newStatusName:
        body.newStatusName !== undefined
          ? String(body.newStatusName)
          : undefined,
    });
    return NextResponse.json({ issue });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update Jira ticket";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
