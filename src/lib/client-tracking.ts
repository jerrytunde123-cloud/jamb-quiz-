/**
 * Browser-side helpers for first-party analytics.
 *
 * A random visitor id is persisted in localStorage (and a tab id in
 * sessionStorage) so the dashboard can separate page views from people
 * without using cookies or collecting personal data.
 */
const VISITOR_KEY = "utmelab_visitor_id";
const SESSION_KEY = "utmelab_session_id";

function randomId(prefix: string): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {
    /* fall through to the Math.random fallback */
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 12)}`;
}

function readStorage(kind: "local" | "session", key: string): string {
  if (typeof window === "undefined") return "";
  try {
    const store = kind === "local" ? window.localStorage : window.sessionStorage;
    return store.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeStorage(kind: "local" | "session", key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    const store = kind === "local" ? window.localStorage : window.sessionStorage;
    store.setItem(key, value);
  } catch {
    /* private mode can reject storage writes */
  }
}

export function getVisitorId(): string {
  let id = readStorage("local", VISITOR_KEY);
  if (!id) {
    id = randomId("v");
    writeStorage("local", VISITOR_KEY, id);
  }
  return id;
}

export function getSessionId(): string {
  let id = readStorage("session", SESSION_KEY);
  if (!id) {
    id = randomId("s");
    writeStorage("session", SESSION_KEY, id);
  }
  return id;
}

/** POST without blocking navigation; sendBeacon survives page unloads. */
function send(payload: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  const body = JSON.stringify(payload);

  try {
    if (typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/track", blob)) return;
    }
  } catch {
    /* fall back to fetch below */
  }

  void fetch("/api/track", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {
    /* analytics must never break the UI */
  });
}

/** Record a page view for the current path. */
export function trackPageView(path: string): void {
  send({
    type: "view",
    path,
    referrer: typeof document !== "undefined" ? document.referrer : "",
    visitorId: getVisitorId(),
    sessionId: getSessionId(),
  });
}

export interface ShareEvent {
  platform: "whatsapp" | "telegram" | "copy" | string;
  subject?: string;
  kind?: "subject" | "result" | string;
  message?: string;
}

/** Record a share-button click. */
export function trackShare({ platform, subject, kind, message }: ShareEvent): void {
  send({
    type: "share",
    platform,
    subject: subject || "",
    kind: kind || "subject",
    message: message || "",
    visitorId: getVisitorId(),
  });
}
