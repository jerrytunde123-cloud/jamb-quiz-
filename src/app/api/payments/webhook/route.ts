import { NextResponse } from "next/server";
import { queryOne } from "@/lib/turso";
import {
  getPaystackSecret,
  isValidPaystackSignature,
  settlePayment,
} from "@/lib/monetization";

export const dynamic = "force-dynamic";

interface PaystackWebhookEvent {
  event?: string;
  data?: {
    reference?: string;
    status?: string;
    amount?: number;
    currency?: string;
    channel?: string;
  };
}

/**
 * POST /api/payments/webhook
 *
 * Paystack server-to-server webhook. Signature is verified against the raw
 * request body with PAYSTACK_SECRET_KEY; `charge.success` settles the matching
 * payment idempotently (the callback route uses the same settlement logic).
 */
export async function POST(req: Request) {
  const secret = getPaystackSecret();
  if (!secret) {
    return NextResponse.json(
      { error: "Paystack is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-paystack-signature") || "";
  if (!isValidPaystackSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let event: PaystackWebhookEvent;
  try {
    event = JSON.parse(rawBody) as PaystackWebhookEvent;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  try {
    if (event.event === "charge.success" && event.data?.reference) {
      const reference = String(event.data.reference);
      const payment = await queryOne<{ reference: string; amount_kobo: number }>(
        `SELECT reference, amount_kobo FROM payments WHERE reference = ?`,
        [reference]
      );
      if (!payment) {
        console.warn("[paystack] webhook for unknown reference", reference);
      } else if (Number(event.data.amount) !== Number(payment.amount_kobo)) {
        console.warn(
          "[paystack] webhook amount mismatch",
          reference,
          event.data.amount,
          payment.amount_kobo
        );
      } else if (
        event.data.currency &&
        String(event.data.currency).toUpperCase() !== "NGN"
      ) {
        console.warn(
          "[paystack] webhook currency mismatch",
          reference,
          event.data.currency
        );
      } else {
        await settlePayment(reference, {
          providerStatus: "success",
          channel: event.data.channel,
        });
      }
    }
  } catch (err) {
    console.error(
      "[paystack] webhook processing failed:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "Webhook processing failed." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
