import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { detectCycleOverlaps, getEffectivePaymentCycleRange } from "@/lib/calendar";
import {
  deleteCycleOverride,
  getCalendarSettings,
  getCycleOverrides,
  saveCycleOverride,
} from "@/lib/calendar-repo";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const cycleKey = searchParams.get("cycleKey");
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  const settings = await getCalendarSettings(user.userId);
  const overrides = await getCycleOverrides(user.userId);

  if (cycleKey && startDate && endDate) {
    const overlaps = detectCycleOverlaps(
      cycleKey,
      startDate,
      endDate,
      settings.paymentCycleStartDay,
      overrides
    );
    return NextResponse.json({ overlaps });
  }

  if (cycleKey) {
    const range = getEffectivePaymentCycleRange(
      cycleKey,
      settings.paymentCycleStartDay,
      overrides
    );
    const overlaps = detectCycleOverlaps(
      cycleKey,
      range.startDate,
      range.endDate,
      settings.paymentCycleStartDay,
      overrides
    );
    return NextResponse.json({ cycleKey, ...range, overlaps });
  }

  return NextResponse.json({
    overrides: Array.from(overrides.values()),
  });
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const { cycleKey, startDate, endDate, force } = body;

    if (
      !cycleKey ||
      !/^\d{4}-\d{2}$/.test(cycleKey) ||
      !startDate ||
      !endDate ||
      startDate > endDate
    ) {
      return NextResponse.json(
        { error: "Invalid cycleKey, startDate, or endDate" },
        { status: 400 }
      );
    }

    const result = await saveCycleOverride({
      userId: user.userId,
      cycleKey,
      startDate,
      endDate,
      force: Boolean(force),
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: "Payment cycle overlaps with an adjacent cycle",
          overlaps: result.overlaps,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ ok: true, overlaps: result.overlaps });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save cycle override";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const cycleKey = searchParams.get("cycleKey");
  if (!cycleKey) {
    return NextResponse.json({ error: "Missing cycleKey" }, { status: 400 });
  }
  await deleteCycleOverride(user.userId, cycleKey);
  return NextResponse.json({ ok: true });
}
