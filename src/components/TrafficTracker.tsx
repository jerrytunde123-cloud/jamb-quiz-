"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackPageView } from "@/lib/client-tracking";

/**
 * Records one page view per client-side navigation. Mounted once in the root
 * layout so every public page is covered, including shared `/s/...` links.
 */
export function TrafficTracker() {
  const pathname = usePathname();
  const lastTracked = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname) return;
    if (pathname.startsWith("/admin") || pathname.startsWith("/api")) return;
    // React strict mode runs effects twice in development; don't double count.
    if (lastTracked.current === pathname) return;
    lastTracked.current = pathname;
    trackPageView(pathname);
  }, [pathname]);

  return null;
}

export default TrafficTracker;
