"use client";

import Link from "next/link";
import { useAccount } from "./AccountProvider";
import { formatNaira } from "@/lib/monetization-shared";

/**
 * Compact wallet balance pill shown in the home, Arena and quiz app bars.
 * Links to the wallet page where top-ups and plans live.
 */
export function WalletChip({
  variant = "arena",
}: {
  variant?: "arena" | "home";
}) {
  const { account, loading } = useAccount();
  const label = account
    ? formatNaira(account.balanceKobo)
    : loading
    ? "₦…"
    : "Wallet";

  return (
    <Link
      href="/wallet"
      className={`wallet-chip wallet-chip-${variant} ${
        account?.unlimited ? "is-unlimited" : ""
      }`}
      title={
        account?.unlimited
          ? `Wallet balance ${label} · Unlimited access active`
          : `Wallet balance ${label} · Top up or buy a plan`
      }
      aria-label={`Wallet balance ${label}. Open wallet and plans.`}
    >
      <i className="fas fa-wallet" aria-hidden="true" />
      <span className="wallet-chip-balance">{label}</span>
      {account?.unlimited ? (
        <i
          className="fas fa-bolt wallet-chip-bolt"
          aria-hidden="true"
          title="Unlimited access active"
        />
      ) : null}
    </Link>
  );
}

export default WalletChip;
