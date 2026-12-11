"use client";

import { ReactNode, useCallback, useEffect, useRef } from "react";
import { isMobileWhatsApp } from "@/lib/whatsapp";

interface WhatsAppChannelLinkProps {
  href: string;
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  id?: string;
  target?: string;
  rel?: string;
  title?: string;
  ariaLabel?: string;
  ariaDisabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}

/** Pull the channel invite code out of a WhatsApp channel URL. */
function getChannelCode(href: string): string | null {
  try {
    const url = new URL(href);
    const match = url.pathname.match(/\/channel\/([^/?#]+)/i);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

/**
 * WhatsApp channel link.
 *
 * On phones the click opens WhatsApp's own channel scheme
 * (`whatsapp://channel/<code>`). That is what makes iOS show its native
 * "Open in WhatsApp?" prompt and what opens the channel inside the app
 * (Messenger or Business, whichever is installed).
 *
 * If the app is missing — or the visitor cancels the prompt — we fall back to
 * the normal `https://whatsapp.com/channel/<code>` web page.
 */
export function WhatsAppChannelLink({
  href,
  children,
  className = "",
  style,
  id,
  target,
  rel,
  title,
  ariaLabel,
  ariaDisabled,
  onClick,
}: WhatsAppChannelLinkProps) {
  const pendingRef = useRef(false);
  const appOpenedRef = useRef(false);
  const startedAtRef = useRef(0);

  const tryBrowserFallback = useCallback(() => {
    if (!pendingRef.current) return;
    if (document.visibilityState !== "visible") return;
    // The app opened at some point, so don't override the user's choice.
    if (appOpenedRef.current) {
      pendingRef.current = false;
      return;
    }
    // Ignore the first focus/blur while the native prompt is coming up.
    if (Date.now() - startedAtRef.current < 1500) return;

    pendingRef.current = false;
    window.location.href = href;
  }, [href]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        appOpenedRef.current = true;
        pendingRef.current = false;
        return;
      }
      tryBrowserFallback();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", tryBrowserFallback);
    window.addEventListener("pageshow", tryBrowserFallback);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", tryBrowserFallback);
      window.removeEventListener("pageshow", tryBrowserFallback);
    };
  }, [tryBrowserFallback]);

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented) return;

    const code = getChannelCode(href);
    if (!isMobileWhatsApp() || !code) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }

    e.preventDefault();
    pendingRef.current = true;
    appOpenedRef.current = false;
    startedAtRef.current = Date.now();

    window.location.href = `whatsapp://channel/${code}`;

    // If the app never opened (or the prompt was cancelled), show the channel
    // page in the browser instead of leaving the visitor stuck.
    window.setTimeout(tryBrowserFallback, 1800);
  };

  return (
    <a
      id={id}
      className={className}
      style={style}
      href={href}
      target={target}
      rel={rel}
      title={title}
      aria-label={ariaLabel}
      aria-disabled={ariaDisabled}
      onClick={handleClick}
    >
      {children}
    </a>
  );
}

export default WhatsAppChannelLink;
