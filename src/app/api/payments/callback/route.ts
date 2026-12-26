import { NextResponse } from "next/server";
import { verifyAndSettlePayment } from "@/lib/monetization";
import { getPublicBaseUrl } from "@/lib/public-url";

export const dynamic = "force-dynamic";

/**
 * GET /api/payments/callback?reference=...
 *
 * Paystack redirects the learner's browser here after checkout. We verify the
 * transaction server-side with Paystack before crediting the wallet or
 * activating the pass, then send the learner to their wallet page.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const reference = (url.searchParams.get("reference") || "").trim();
  const publicBaseUrl = getPublicBaseUrl(req);

  let target = "/wallet?payment=failed";
  try {
    if (reference) {
      const result = await verifyAndSettlePayment(reference);
      if (result.ok && result.payment) {
        target = `/wallet?payment=success&purpose=${encodeURIComponent(
          result.payment.purpose
        )}&reference=${encodeURIComponent(reference)}`;
      } else {
        const purpose = result.payment?.purpose
          ? `&purpose=${encodeURIComponent(result.payment.purpose)}`
          : "";
        target = `/wallet?payment=failed${purpose}&reference=${encodeURIComponent(
          reference
        )}`;
      }
    }
  } catch (err) {
    console.error(
      "[payments] callback verification failed:",
      err instanceof Error ? err.message : err
    );
    target = `/wallet?payment=failed&reference=${encodeURIComponent(reference)}`;
  }

  return NextResponse.redirect(new URL(target, publicBaseUrl));
}
