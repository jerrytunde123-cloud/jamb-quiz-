import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArenaShell } from "@/components/ArenaShell";
import { MockCheckout } from "@/components/MockCheckout";
import { getTestCheckout } from "@/lib/monetization";
import {
  formatNaira,
  paymentPurposeLabel,
} from "@/lib/monetization-shared";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Test Checkout · UTME LAB",
  robots: { index: false, follow: false },
};

/**
 * Local simulated Paystack checkout, only reachable in test mode (no
 * PAYSTACK_SECRET_KEY configured in development). Production payments always
 * go to Paystack's hosted authorization URL.
 */
export default async function TestCheckoutPage({
  params,
}: {
  params: Promise<{ reference: string }>;
}) {
  const { reference } = await params;
  const checkout = await getTestCheckout(decodeURIComponent(reference));
  if (!checkout) notFound();

  return (
    <ArenaShell>
      <section className="wallet-screen arena-screen">
        <div className="arena-hero wallet-hero">
          <span className="arena-eyebrow">
            <i className="fas fa-flask" /> Local Test Checkout
          </span>
          <h1>Paystack Test Payment</h1>
          <p>
            No live Paystack secret key is configured, so this page simulates a
            successful Paystack checkout for local preview. The same wallet and
            pass crediting code runs after verification.
          </p>
        </div>

        <div className="wallet-card mock-checkout-card">
          <div className="wallet-balance-top">
            <span className="wallet-balance-label">Paying for</span>
            <span className="wallet-status-pill trial">Test mode</span>
          </div>
          <h2 className="section-title">
            {paymentPurposeLabel(checkout.purpose)}
          </h2>
          <div className="wallet-balance-amount">
            {formatNaira(checkout.amountKobo)}
          </div>
          <p className="wallet-card-desc">
            Reference: <code>{checkout.reference}</code>
          </p>
          {checkout.status === "success" ? (
            <p className="muted small">
              This test payment is already completed.
            </p>
          ) : null}
          <MockCheckout
            reference={checkout.reference}
            amountKobo={checkout.amountKobo}
            alreadyPaid={checkout.status === "success"}
          />
          <p className="wallet-card-note">
            <i className="fas fa-circle-info" /> In production this step happens
            on Paystack&apos;s secure checkout page.{" "}
            <Link href="/wallet">Cancel and return to wallet</Link>
          </p>
        </div>
      </section>
    </ArenaShell>
  );
}
