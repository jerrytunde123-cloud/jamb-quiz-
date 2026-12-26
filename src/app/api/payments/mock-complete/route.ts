import { NextResponse } from "next/server";
import {
  PaymentError,
  completeTestPayment,
} from "@/lib/monetization";

export const dynamic = "force-dynamic";

/**
 * POST /api/payments/mock-complete
 * Body: { reference: string }
 *
 * Local test-mode equivalent of a successful Paystack charge. Disabled unless
 * no Paystack key is configured and the app is not running in production.
 */
export async function POST(req: Request) {
  let body: { reference?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  if (!reference) {
    return NextResponse.json({ error: "Missing payment reference." }, { status: 400 });
  }

  try {
    const result = await completeTestPayment(reference);
    if (!result.ok) {
      return NextResponse.json(
        { error: "This test payment could not be completed." },
        { status: 400 }
      );
    }
    return NextResponse.json({
      ok: true,
      redirect: `/api/payments/callback?reference=${encodeURIComponent(reference)}`,
    });
  } catch (err) {
    if (err instanceof PaymentError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error(
      "[payments] test checkout failed:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "Could not complete the test payment." },
      { status: 500 }
    );
  }
}
