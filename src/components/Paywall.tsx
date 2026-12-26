"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount } from "./AccountProvider";
import {
  PLAN_META,
  PLAN_ORDER,
  PLAN_PRICE_KOBO,
  formatNaira,
  purposeForPlan,
  type PlanKind,
} from "@/lib/monetization-shared";

interface PaywallProps {
  isOpen: boolean;
  onClose?: () => void;
  /** Called after a wallet purchase succeeds, so the caller can retry start. */
  onUnlocked: () => void;
}

/**
 * Upgrade modal shown when the daily free trial is already used and the
 * learner tries to start another quiz or mock.
 *
 * - Wallet payments succeed immediately and retry the quiz/mock start.
 * - Paystack payments redirect to secure checkout and return via /wallet.
 */
export function Paywall({ isOpen, onClose, onUnlocked }: PaywallProps) {
  // Mount the dialog only while open so busy/error state always starts clean.
  if (!isOpen) return null;
  return <PaywallDialog onClose={onClose} onUnlocked={onUnlocked} />;
}

function PaywallDialog({ onClose, onUnlocked }: Omit<PaywallProps, "isOpen">) {
  const { account, refresh } = useAccount();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const tzOffset = new Date().getTimezoneOffset();
  const balanceKobo = account?.balanceKobo ?? 0;

  async function payWithWallet(plan: PlanKind) {
    setBusy(`wallet-${plan}`);
    setError(null);
    try {
      const res = await fetch("/api/wallet/purchase", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan, tzOffset }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error ?? "Could not complete payment from wallet.");
      }
      await refresh();
      setBusy(null);
      onUnlocked();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Payment failed. Please try again.");
      setBusy(null);
    }
  }

  async function payWithPaystack(plan: PlanKind) {
    setBusy(`paystack-${plan}`);
    setError(null);
    try {
      const res = await fetch("/api/payments/initialize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ purpose: purposeForPlan(plan), tzOffset }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.authorizationUrl) {
        throw new Error(data?.error ?? "Could not start Paystack checkout.");
      }
      window.location.assign(String(data.authorizationUrl));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not start checkout. Please try again."
      );
      setBusy(null);
    }
  }

  return (
    <div
      className="paywall"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="paywall-card">
        {onClose ? (
          <button
            type="button"
            className="close-x paywall-close"
            onClick={onClose}
            aria-label="Close unlock options"
            title="Close"
          >
            ✕
          </button>
        ) : null}

        <div className="paywall-icon" aria-hidden="true">
          <i className="fas fa-lock-open" />
        </div>
        <span className="arena-eyebrow paywall-eyebrow">
          <i className="fas fa-bolt" /> Unlock Unlimited Access
        </span>
        <h2 id="paywall-title" className="paywall-title">
          Today&apos;s free trial is used
        </h2>
        <p className="paywall-sub">
          You get <strong>1 free trial every day</strong> on any subject quiz or
          full 4-subject mock. Unlock unlimited practice for today or the whole
          week with a plan below.
        </p>

        <div className="paywall-wallet-row">
          <span>
            <i className="fas fa-wallet" aria-hidden="true" /> Wallet balance
          </span>
          <strong>{account ? formatNaira(account.balanceKobo) : "…"}</strong>
        </div>

        {error ? (
          <p className="paywall-error" role="alert">
            <i className="fas fa-circle-exclamation" /> {error}
          </p>
        ) : null}

        <div className="paywall-plans">
          {PLAN_ORDER.map((plan) => {
            const price = PLAN_PRICE_KOBO[plan];
            const meta = PLAN_META[plan];
            const canUseWallet = Boolean(account) && balanceKobo >= price;
            const walletBusy = busy === `wallet-${plan}`;
            const paystackBusy = busy === `paystack-${plan}`;
            return (
              <div
                key={plan}
                className={`paywall-plan ${plan === "day" ? "featured" : ""}`}
              >
                <div className="paywall-plan-head">
                  <div className="paywall-plan-copy">
                    <strong>
                      {meta.label}
                      {meta.badge ? (
                        <span className="paywall-badge">{meta.badge}</span>
                      ) : null}
                    </strong>
                    <span>{meta.description}</span>
                  </div>
                  <span className="paywall-price">{formatNaira(price)}</span>
                </div>

                <div className="paywall-plan-actions">
                  {canUseWallet ? (
                    <button
                      type="button"
                      className="paywall-btn wallet"
                      disabled={Boolean(busy)}
                      onClick={() => void payWithWallet(plan)}
                    >
                      {walletBusy ? (
                        <>
                          <i className="fas fa-circle-notch fa-spin" /> Paying
                          from wallet…
                        </>
                      ) : (
                        <>
                          <i className="fas fa-wallet" /> Pay{" "}
                          {formatNaira(price)} from wallet
                        </>
                      )}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="paywall-btn paystack"
                    disabled={Boolean(busy)}
                    onClick={() => void payWithPaystack(plan)}
                  >
                    {paystackBusy ? (
                      <>
                        <i className="fas fa-circle-notch fa-spin" /> Starting
                        checkout…
                      </>
                    ) : (
                      <>
                        <i className="fas fa-credit-card" /> Pay online or pay now
                      </>
                    )}
                  </button>
                </div>
                {!canUseWallet ? (
                  <p className="paywall-wallet-hint">
                    Wallet balance is below {formatNaira(price)} — pay directly
                    with Paystack or{" "}
                    <Link href="/wallet" onClick={onClose}>
                      top up your wallet
                    </Link>
                    .
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="paywall-foot">
          <span>
            <i className="fas fa-gift" /> New learners get a{" "}
            {formatNaira(account?.welcomeBonusKobo ?? 15000)} welcome bonus.
          </span>
          <Link href="/wallet" onClick={onClose} className="paywall-wallet-link">
            Open wallet &amp; top up <i className="fas fa-arrow-right" />
          </Link>
        </div>
        {account?.paymentProvider.testMode ? (
          <p className="paywall-test-note">
            <i className="fas fa-flask" /> Local test mode: Paystack keys are
            not configured, so checkout is simulated for preview.
          </p>
        ) : null}
      </div>
    </div>
  );
}

export default Paywall;
