"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AccountProfile } from "@/lib/monetization-shared";

interface AccountContextValue {
  account: AccountProfile | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<AccountProfile | null>;
}

const AccountContext = createContext<AccountContextValue | null>(null);

function readStoredNickname(): string {
  try {
    if (typeof window === "undefined") return "";
    return (
      localStorage.getItem("nickname") ||
      localStorage.getItem("jamb-quiz-nickname") ||
      ""
    ).trim();
  } catch {
    return "";
  }
}

/**
 * Loads and keeps the browser learner's wallet/pass profile in sync across the
 * app. Mounted once in the root layout so the header balance chip, paywall and
 * wallet page all share the same `/api/account` snapshot.
 */
export function AccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latestRequest = useRef(0);

  const refresh = useCallback(async (): Promise<AccountProfile | null> => {
    // Every refresh performs a real fetch; only the newest response is applied
    // so a slow earlier request (e.g. from before a purchase) cannot overwrite
    // fresher balance/pass state.
    const requestId = ++latestRequest.current;
    try {
      const query = new URLSearchParams({
        tzOffset: String(new Date().getTimezoneOffset()),
      });
      const nickname = readStoredNickname();
      if (nickname) query.set("nickname", nickname);

      const res = await fetch(`/api/account?${query.toString()}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) throw new Error("Your wallet is temporarily unavailable.");
      const data = (await res.json()) as AccountProfile;
      if (requestId === latestRequest.current) {
        setAccount(data);
        setError(null);
      }
      return data;
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Your wallet is temporarily unavailable.";
      if (requestId === latestRequest.current) {
        setError(message);
      }
      return null;
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => {
      void refresh();
    }, 0);

    const onRefresh = () => {
      void refresh();
    };
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === "nickname" ||
        e.key === "jamb-quiz-nickname"
      ) {
        void refresh();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };

    window.addEventListener("wallet:refresh", onRefresh);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onRefresh);
    window.addEventListener("local-storage:nickname", onRefresh);
    window.addEventListener("local-storage:jamb-quiz-nickname", onRefresh);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearTimeout(initial);
      window.removeEventListener("wallet:refresh", onRefresh);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener("local-storage:nickname", onRefresh);
      window.removeEventListener("local-storage:jamb-quiz-nickname", onRefresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  const value = useMemo<AccountContextValue>(
    () => ({ account, loading, error, refresh }),
    [account, loading, error, refresh]
  );

  return (
    <AccountContext.Provider value={value}>{children}</AccountContext.Provider>
  );
}

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) {
    throw new Error("useAccount must be used inside AccountProvider");
  }
  return ctx;
}

/** Ask every mounted wallet consumer to re-fetch `/api/account`. */
export function requestWalletRefresh(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("wallet:refresh"));
  }
}
