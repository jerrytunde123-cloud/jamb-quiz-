"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "./AccountProvider";
import {
  PLAN_META,
  PLAN_ORDER,
  PLAN_PRICE_KOBO,
  TOPUP_MAX_KOBO,
  TOPUP_MIN_KOBO,
  TOPUP_PRESET_NAIRA,
  WEEKLY_WALLET_REWARDS_KOBO,
  formatDbDateTime,
  formatLocalDateTime,
  formatNaira,
  formatSignedNaira,
  paymentPurposeLabel,
  purposeForPlan,
  type PlanKind,
} from "@/lib/monetization-shared";

interface WalletPanelProps {
  paymentStatus?: string | null;
  paymentPurpose?: string | null;
  paymentReference?: string | null;
}

function transactionIcon(type: string): string {
  switch (type) {
    case "welcome_bonus":
      return "fa-gift";
    case "topup":
      return "fa-plus";
    case "day_pass":
      return "fa-bolt";
    case "weekly_pass":
      return "fa-calendar-week";
    case "monthly_pass":
      return "fa-calendar-days";
    case "weekly_reward":
      return "fa-trophy";
    default:
      return "fa-receipt";
  }
}

export function WalletPanel({
  paymentStatus,
  paymentPurpose,
  paymentReference,
}: WalletPanelProps) {
  const { account, loading, error, refresh } = useAccount();
  const [topupNaira, setTopupNaira] = useState("100");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [dismissedPayment, setDismissedPayment] = useState(false);

  // After returning from checkout, refresh the profile and clean the URL so a
  // reload doesn't replay the payment banner.
  useEffect(() => {
    if (!paymentStatus) return;
    void refresh();
    try {
      window.history.replaceState({}, "", "/wallet");
    } catch {
      /* ignore history errors */
    }
  }, [paymentStatus, refresh]);

  const paymentBanner = useMemo(() => {
    if (!paymentStatus) return null;
    const purposeLabel = paymentPurpose
      ? paymentPurposeLabel(paymentPurpose)
      : "Payment";
    if (paymentStatus === "success") {
      return {
        kind: "ok" as const,
        text:
          paymentPurpose === "wallet_topup"
            ? "Payment successful — your wallet has been topped up."
            : `Payment successful — your ${purposeLabel} is now active. Unlimited access unlocked!`,
      };
    }
    return {
      kind: "error" as const,
      text: `Payment was not completed${
        paymentReference ? ` (ref: ${paymentReference})` : ""
      }. If you were debited, contact support with this reference.`,
    };
  }, [paymentStatus, paymentPurpose, paymentReference]);

  const tzOffset = new Date().getTimezoneOffset();
  const amountNaira = Number(topupNaira);
  const amountKobo = Math.round(amountNaira * 100);
  const topupValid =
    Number.isFinite(amountNaira) &&
    amountKobo >= TOPUP_MIN_KOBO &&
    amountKobo <= TOPUP_MAX_KOBO;

  async function startTopup() {
    if (!topupValid) {
      setNotice({
        kind: "error",
        text: `Enter a top-up amount between ${formatNaira(
          TOPUP_MIN_KOBO
        )} and ${formatNaira(TOPUP_MAX_KOBO)}.`,
      });
      return;
    }
    setBusy("topup");
    setNotice(null);
    try {
      const res = await fetch("/api/payments/initialize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          purpose: "wallet_topup",
          amountKobo,
          tzOffset,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.authorizationUrl) {
        throw new Error(data?.error ?? "Could not start top-up checkout.");
      }
      window.location.assign(String(data.authorizationUrl));
    } catch (e) {
      setNotice({
        kind: "error",
        text: e instanceof Error ? e.message : "Could not start top-up.",
      });
      setBusy(null);
    }
  }

  async function buyPlanWithWallet(plan: PlanKind) {
    setBusy(`wallet-${plan}`);
    setNotice(null);
    try {
      const res = await fetch("/api/wallet/purchase", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan, tzOffset }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error ?? "Could not complete purchase from wallet.");
      }
      await refresh();
      setNotice({
        kind: "ok",
        text: `${PLAN_META[plan].label} activated — unlimited access unlocked.`,
      });
    } catch (e) {
      setNotice({
        kind: "error",
        text: e instanceof Error ? e.message : "Purchase failed.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function buyPlanWithPaystack(plan: PlanKind) {
    setBusy(`paystack-${plan}`);
    setNotice(null);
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
      setNotice({
        kind: "error",
        text: e instanceof Error ? e.message : "Could not start checkout.",
      });
      setBusy(null);
    }
  }

  if (!account && loading) {
    return (
      <section className="wallet-screen arena-screen" aria-busy="true">
        <div className="arena-state-card">
          <div className="arena-loader">
            <i className="fas fa-wallet" />
          </div>
          <h3>Loading your wallet…</h3>
          <p className="muted small">Checking balance, plans and free trial.</p>
        </div>
      </section>
    );
  }

  if (!account) {
    return (
      <section className="wallet-screen arena-screen">
        <div className="arena-state-card">
          <div className="arena-state-icon danger">
            <i className="fas fa-triangle-exclamation" />
          </div>
          <h3>Wallet unavailable</h3>
          <p className="error-text">{error ?? "Could not load your wallet."}</p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void refresh()}
          >
            Try again
          </button>
        </div>
      </section>
    );
  }

  const banner = (dismissedPayment ? null : paymentBanner) ?? notice;
  const activePass = account.activePass;

  return (
    <section className="wallet-screen arena-screen">
      <div className="arena-hero wallet-hero">
        <span className="arena-eyebrow">
          <i className="fas fa-wallet" /> Wallet &amp; Plans
        </span>
        <h1>Practice Wallet</h1>
        <p>
          One free trial every day on any subject quiz or full mock exam. Top up
          your wallet with Paystack or unlock unlimited access with a plan.
        </p>
      </div>

      {banner ? (
        <div
          className={`wallet-banner ${banner.kind === "ok" ? "ok" : "error"}`}
          role={banner.kind === "error" ? "alert" : "status"}
        >
          <i
            className={`fas ${
              banner.kind === "ok" ? "fa-circle-check" : "fa-circle-exclamation"
            }`}
          />
          <span>{banner.text}</span>
          <button
            type="button"
            className="wallet-banner-close"
            onClick={() => {
              setDismissedPayment(true);
              setNotice(null);
            }}
            aria-label="Dismiss message"
          >
            ✕
          </button>
        </div>
      ) : null}

      <div className="wallet-balance-card">
        <div className="wallet-balance-top">
          <span className="wallet-balance-label">
            <i className="fas fa-wallet" /> Wallet balance
          </span>
          <span
            className={`wallet-status-pill ${
              account.unlimited ? "unlimited" : account.freeTrialAvailable ? "trial" : "used"
            }`}
          >
            {account.unlimited
              ? "Unlimited active"
              : account.freeTrialAvailable
              ? "Free trial available"
              : "Free trial used today"}
          </span>
        </div>
        <div className="wallet-balance-amount">
          {formatNaira(account.balanceKobo)}
        </div>
        <div className="wallet-access-note">
          {account.unlimited && activePass ? (
            <>
              <i className="fas fa-bolt" /> <strong>{activePass.label}</strong>{" "}
              active until {formatLocalDateTime(activePass.expiresAt)}.
            </>
          ) : account.freeTrialAvailable ? (
            <>
              <i className="fas fa-gift" /> You have{" "}
              <strong>1 free trial left today</strong> ({account.dayKey}) — use
              it on any subject quiz or the full 4-subject mock.
            </>
          ) : (
            <>
              <i className="fas fa-lock" /> Today&apos;s free trial is used.
              Choose a plan below to keep practising today.
            </>
          )}
        </div>
        <div className="wallet-balance-meta">
          <span>
            <i className="fas fa-shield-halved" /> Wallet linked to this device
          </span>
          <span>
            <i className="fas fa-user" />{" "}
            {account.nickname
              ? `Ranking nickname: ${account.nickname}`
              : "Set a nickname when you start a quiz to receive weekly rewards"}
          </span>
        </div>
      </div>

      {/* Top up ------------------------------------------------------------ */}
      <div className="wallet-card">
        <div className="arena-card-head">
          <span className="arena-section-label">Top up wallet</span>
          <span className="muted small">Secured by Paystack</span>
        </div>
        <p className="wallet-card-desc">
          Add money to your wallet to buy any plan instantly. Minimum top-up is{" "}
          {formatNaira(TOPUP_MIN_KOBO)}.
        </p>
        <div className="wallet-topup-presets" role="group" aria-label="Top-up amounts">
          {TOPUP_PRESET_NAIRA.map((naira) => (
            <button
              key={naira}
              type="button"
              className={`wallet-amount-chip ${
                topupNaira === String(naira) ? "selected" : ""
              }`}
              onClick={() => setTopupNaira(String(naira))}
              aria-pressed={topupNaira === String(naira)}
            >
              {formatNaira(naira * 100)}
            </button>
          ))}
        </div>
        <div className="wallet-topup-row">
          <label className="wallet-amount-input">
            <span>₦</span>
            <input
              type="number"
              inputMode="numeric"
              min={TOPUP_MIN_KOBO / 100}
              max={TOPUP_MAX_KOBO / 100}
              step={50}
              value={topupNaira}
              onChange={(e) => setTopupNaira(e.target.value)}
              aria-label="Custom top-up amount in naira"
              placeholder="Amount"
            />
          </label>
          <button
            type="button"
            className="btn-primary wallet-topup-btn"
            disabled={busy !== null || !topupValid}
            onClick={() => void startTopup()}
          >
            {busy === "topup" ? (
              <>
                <i className="fas fa-circle-notch fa-spin" /> Starting…
              </>
            ) : (
              <>
                <i className="fas fa-credit-card" /> Top up{" "}
                {topupValid ? formatNaira(amountKobo) : ""}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Plans ------------------------------------------------------------- */}
      <div className="wallet-plans-head">
        <div>
          <span className="arena-section-label">Unlimited plans</span>
          <h2 className="section-title">Choose your access</h2>
        </div>
        <span className="muted small">Pay from wallet or Paystack</span>
      </div>

      <div className="wallet-plans">
        {PLAN_ORDER.map((plan) => {
          const price = PLAN_PRICE_KOBO[plan];
          const meta = PLAN_META[plan];
          const dayBlocked = plan === "day" && account.unlimited;
          const canWallet = account.balanceKobo >= price && !dayBlocked;
          const walletBusy = busy === `wallet-${plan}`;
          const paystackBusy = busy === `paystack-${plan}`;
          const extendsActive =
            account.unlimited && (plan === "week" || plan === "month");
          return (
            <div
              key={plan}
              className={`wallet-plan-card ${plan === "day" ? "featured" : ""} ${
                dayBlocked ? "is-active" : ""
              }`}
            >
              <div className="wallet-plan-top">
                <div>
                  <span className="arena-step-label">{meta.short}</span>
                  <h3>
                    {meta.label}
                    {meta.badge ? (
                      <span className="paywall-badge">{meta.badge}</span>
                    ) : null}
                  </h3>
                </div>
                <span className="wallet-plan-price">{formatNaira(price)}</span>
              </div>
              <p className="wallet-plan-desc">{meta.description}</p>
              {extendsActive ? (
                <p className="wallet-plan-note">
                  <i className="fas fa-plus-circle" /> Extends your current
                  unlimited access.
                </p>
              ) : null}
              <div className="wallet-plan-actions">
                <button
                  type="button"
                  className="wallet-plan-btn wallet"
                  disabled={busy !== null || !canWallet}
                  onClick={() => void buyPlanWithWallet(plan)}
                >
                  {walletBusy ? (
                    <>
                      <i className="fas fa-circle-notch fa-spin" /> Paying…
                    </>
                  ) : dayBlocked ? (
                    <>
                      <i className="fas fa-circle-check" /> Active now
                    </>
                  ) : account.balanceKobo < price ? (
                    <>
                      <i className="fas fa-wallet" /> Wallet balance too low
                    </>
                  ) : (
                    <>
                      <i className="fas fa-wallet" /> Pay from wallet
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="wallet-plan-btn paystack"
                  disabled={busy !== null || dayBlocked}
                  onClick={() => void buyPlanWithPaystack(plan)}
                >
                  {paystackBusy ? (
                    <>
                      <i className="fas fa-circle-notch fa-spin" /> Starting…
                    </>
                  ) : dayBlocked ? (
                    <>
                      <i className="fas fa-circle-check" /> Active now
                    </>
                  ) : (
                    <>
                      <i className="fas fa-credit-card" /> Pay online
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Weekly rewards ---------------------------------------------------- */}
      <div className="wallet-card wallet-rewards-card">
        <div className="arena-card-head">
          <span className="arena-section-label">Weekly ranking rewards</span>
          <Link href="/weekly" className="wallet-inline-link">
            View ranking <i className="fas fa-arrow-right" />
          </Link>
        </div>
        <p className="wallet-card-desc">
          Finish in the top 3 of the weekly 4-subject mock ranking and win wallet
          cash automatically — paid once each week when the week ends. The{" "}
          <Link href="/weekly/subjects" className="wallet-inline-link">
            all-subject weekly ranking
          </Link>{" "}
          also pays ₦100 each to 1st–3rd and ₦50 each to 4th–5th.
        </p>
        <div className="wallet-reward-podium">
          {WEEKLY_WALLET_REWARDS_KOBO.map((amount, index) => (
            <div
              key={index}
              className={`wallet-reward-item rank-${index + 1}`}
            >
              <span className="wallet-reward-medal">
                {index === 0 ? "🥇" : index === 1 ? "🥈" : "🥉"}
              </span>
              <strong>{formatNaira(amount)}</strong>
              <span>
                {index === 0 ? "1st place" : index === 1 ? "2nd place" : "3rd place"}
              </span>
            </div>
          ))}
        </div>
        <p className="wallet-card-note">
          <i className="fas fa-circle-info" /> Rewards are credited to the
          wallet linked to your ranking nickname. Keep the same nickname when
          you take mock exams.
        </p>
      </div>

      {/* Transactions ------------------------------------------------------ */}
      <div className="wallet-card">
        <div className="arena-card-head">
          <span className="arena-section-label">Recent transactions</span>
          <span className="muted small">
            {account.transactions.length} record
            {account.transactions.length === 1 ? "" : "s"}
          </span>
        </div>
        {account.transactions.length === 0 ? (
          <p className="muted small wallet-empty">
            No transactions yet. Your welcome bonus and top-ups will appear here.
          </p>
        ) : (
          <div className="wallet-tx-list">
            {account.transactions.map((tx) => (
              <div className="wallet-tx-row" key={tx.id}>
                <span
                  className={`wallet-tx-icon ${
                    tx.amountKobo >= 0 ? "credit" : "debit"
                  }`}
                >
                  <i className={`fas ${transactionIcon(tx.type)}`} />
                </span>
                <span className="wallet-tx-copy">
                  <strong>{tx.description || tx.type}</strong>
                  <small>{formatDbDateTime(tx.createdAt)}</small>
                </span>
                <span
                  className={`wallet-tx-amount ${
                    tx.amountKobo >= 0 ? "credit" : "debit"
                  }`}
                >
                  {formatSignedNaira(tx.amountKobo)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="wallet-foot-note">
        {account.paymentProvider.testMode ? (
          <>
            <i className="fas fa-flask" /> Local test mode: no{" "}
            <code>PAYSTACK_SECRET_KEY</code> is configured, so checkout uses a
            simulated payment page. Add your Paystack secret key to{" "}
            <code>.env.local</code> to accept live payments.
          </>
        ) : (
          <>
            <i className="fas fa-lock" /> Payments are processed securely by
            Paystack. You will be redirected to Paystack to complete payment.
          </>
        )}
      </p>
    </section>
  );
}

export default WalletPanel;
