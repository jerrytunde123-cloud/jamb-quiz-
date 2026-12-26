"use client";

import { useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/monetization-shared";

interface MockCheckoutProps {
  reference: string;
  amountKobo: number;
  alreadyPaid: boolean;
}

/**
 * Local test-mode checkout button. Posts to /api/payments/mock-complete, which
 * settles the payment exactly like a verified Paystack charge and then sends
 * the browser through the normal callback route.
 */
export function MockCheckout({
  reference,
  amountKobo,
  alreadyPaid,
}: MockCheckoutProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function complete() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/payments/mock-complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reference }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.redirect) {
        throw new Error(data?.error ?? "Could not complete the test payment.");
      }
      window.location.assign(String(data.redirect));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not complete the test payment."
      );
      setBusy(false);
    }
  }

  return (
    <div className="mock-checkout-actions">
      {error ? (
        <p className="paywall-error" role="alert">
          <i className="fas fa-circle-exclamation" /> {error}
        </p>
      ) : null}
      <button
        type="button"
        className="btn-primary wallet-topup-btn"
        disabled={busy}
        onClick={() => void complete()}
      >
        {busy ? (
          <>
            <i className="fas fa-circle-notch fa-spin" /> Completing payment…
          </>
        ) : alreadyPaid ? (
          <>
            <i className="fas fa-circle-check" /> Return to wallet
          </>
        ) : (
          <>
            <i className="fas fa-credit-card" /> Pay {formatNaira(amountKobo)}{" "}
            (test mode)
          </>
        )}
      </button>
      <Link href="/wallet" className="btn-secondary">
        Cancel
      </Link>
    </div>
  );
}

export default MockCheckout;
