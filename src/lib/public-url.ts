/**
 * Public-facing URL helpers for redirects and Paystack callbacks.
 *
 * Render terminates TLS and proxies requests to an internal localhost port, so
 * `new URL(req.url).origin` can be `http://localhost:10000` inside the app.
 * Prefer explicit public URLs (or Render's automatic RENDER_EXTERNAL_URL), then
 * proxy forwarding headers, before falling back to the request URL.
 */

function firstHeaderValue(value: string | null): string {
  return (value || "").split(",")[0].trim();
}

function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Configured public base URL, in priority order:
 * PAYSTACK_CALLBACK_BASE_URL -> NEXT_PUBLIC_APP_URL -> RENDER_EXTERNAL_URL.
 */
export function getConfiguredPublicBaseUrl(): string {
  return normalizeBaseUrl(
    process.env.PAYSTACK_CALLBACK_BASE_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      ""
  );
}

/**
 * Resolve the public base URL (scheme + host, no trailing slash) for a request.
 */
export function getPublicBaseUrl(req: Request): string {
  const configured = getConfiguredPublicBaseUrl();
  if (configured) return configured;

  let requestUrl: URL;
  try {
    requestUrl = new URL(req.url);
  } catch {
    requestUrl = new URL("http://localhost:3000");
  }

  const forwardedHost = firstHeaderValue(req.headers.get("x-forwarded-host"));
  const host =
    forwardedHost || firstHeaderValue(req.headers.get("host")) || requestUrl.host;
  const forwardedProto = firstHeaderValue(
    req.headers.get("x-forwarded-proto")
  ).toLowerCase();
  const protocol =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : requestUrl.protocol.replace(/:$/, "");

  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return requestUrl.origin;
  }
}
