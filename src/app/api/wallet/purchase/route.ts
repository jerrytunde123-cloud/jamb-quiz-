import { NextResponse } from "next/server";
import { PaymentError, purchasePlanWithWallet } from "@/lib/monetization";
import { isPlanKind } from "@/lib/monetization-shared";
import { resolveRequestUserId, withUserCookie } from "@/lib/request-user";

export const dynamic = "force-dynamic";

/**
 * POST /api/wallet/purchase
 * Body: { plan: "day" | "week" | "month", tzOffset?: number }
 *
 * Buys a Day Pass (₦100), Weekly Plan (₦500) or Monthly Plan (₦1,500) using
 * the learner's wallet balance.
 */
export async function POST(req: Request) {
  let body: { plan?: unknown; tzOffset?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { userId } = await resolveRequestUserId();
  if (!isPlanKind(body.plan)) {
    return withUserCookie(
      NextResponse.json({ error: "Choose a valid plan." }, { status: 400 }),
      userId
    );
  }

  try {
    const result = await purchasePlanWithWallet(userId, body.plan, body.tzOffset);
    return withUserCookie(NextResponse.json(result), userId);
  } catch (err) {
    if (err instanceof PaymentError) {
      return withUserCookie(
        NextResponse.json(
          { error: err.message, code: err.code, ...(err.details ?? {}) },
          { status: err.status }
        ),
        userId
      );
    }
    console.error(
      "[wallet] purchase failed:",
      err instanceof Error ? err.message : err
    );
    return withUserCookie(
      NextResponse.json(
        { error: "Could not complete the purchase. Please try again." },
        { status: 500 }
      ),
      userId
    );
  }
}
