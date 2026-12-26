"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { WalletChip } from "./WalletChip";

/**
 * Mock Arena app shell.
 *
 * The mock exam and weekly ranking get their own mobile-first, app-like
 * identity (sticky app bar, aurora backdrop, bottom tab bar) instead of the
 * desktop-style Success Academy page chrome.
 */
export function ArenaShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const onWeekly = pathname.startsWith("/weekly");
  const onMock = pathname.startsWith("/mock");
  const onWallet = pathname.startsWith("/wallet");

  return (
    <div className="arena">
      <div className="arena-aurora" aria-hidden="true">
        <span className="arena-orb arena-orb-1" />
        <span className="arena-orb arena-orb-2" />
        <span className="arena-orb arena-orb-3" />
      </div>

      <header className="arena-appbar">
        <Link href="/" className="arena-icon-btn" aria-label="Back to UTME LAB home">
          <i className="fas fa-chevron-left" />
        </Link>
        <Link href="/mock" className="arena-brand">
          <span className="arena-brand-mark">
            <i className="fas fa-bolt" />
          </span>
          <span className="arena-brand-copy">
            <strong>Mock Arena</strong>
            <small>UTME LAB · JAMB CBT</small>
          </span>
        </Link>
        <WalletChip variant="arena" />
        <Link
          href={onWeekly ? "/mock" : "/weekly"}
          className="arena-icon-btn"
          aria-label={onWeekly ? "Open mock exam" : "Open weekly ranking"}
        >
          <i
            className={`fas ${
              onWeekly ? "fa-clipboard-check" : "fa-ranking-star"
            }`}
          />
        </Link>
      </header>

      <main className="arena-main">{children}</main>

      <nav className="arena-tabbar" aria-label="Mock Arena navigation">
        <Link href="/" className="arena-tab">
          <i className="fas fa-house" />
          <span>Home</span>
        </Link>
        <Link
          href="/mock"
          className={`arena-tab ${onMock ? "active" : ""}`}
          aria-current={onMock ? "page" : undefined}
        >
          <i className="fas fa-clipboard-check" />
          <span>Mock</span>
        </Link>
        <Link
          href="/weekly"
          className={`arena-tab ${onWeekly ? "active" : ""}`}
          aria-current={onWeekly ? "page" : undefined}
        >
          <i className="fas fa-trophy" />
          <span>Weekly</span>
        </Link>
        <Link
          href="/wallet"
          className={`arena-tab ${onWallet ? "active" : ""}`}
          aria-current={onWallet ? "page" : undefined}
        >
          <i className="fas fa-wallet" />
          <span>Wallet</span>
        </Link>
      </nav>
    </div>
  );
}

export default ArenaShell;
