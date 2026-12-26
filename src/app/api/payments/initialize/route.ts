import { NextResponse } from "next/server";
import { PaymentError, initializePayment } from "@/lib/monetization";
import { getPublicBaseUrl } from "@/lib/public-url";
import { resolveRequestUserId, withUserCookie } from "@/lib/request-user";

export const dynamic = "force-dynamic";

/**
 * POST /api/payments/initialize
 * Body: { purpose: "wallet_topup" | "day_pass" | "weekly_plan" | "monthly_plan",
 *         amountKobo?: number, tzOffset?: number }
 *
 * Starts a Paystack checkout (or the local test checkout when no Paystack key
 * is configured in development) and returns its authorization URL.
 */
export async function POST(req: Request) {
  let body: {
    purpose?: unknown;
    amountKobo?: unknown;
    tzOffset?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { userId } = await resolveRequestUserId();

  try {
    const result = await initializePayment(
      userId,
      {
        purpose: body.purpose,
        amountKobo: body.amountKobo,
        tzOffset: body.tzOffset,
      },
      { origin: getPublicBaseUrl(req) }
    );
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
      "[payments] initialize failed:",
      err instanceof Error ? err.message : err
    );
    return withUserCookie(
      NextResponse.json(
        { error: "Could not start payment. Please try again." },
        { status: 500 }
      ),
      userId
    );
  }
}
