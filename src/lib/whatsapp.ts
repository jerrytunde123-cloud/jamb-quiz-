const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile/i;

/** True when the visitor is on a phone that likely has the WhatsApp app. */
export function isMobileWhatsApp() {
  return typeof navigator !== "undefined" && MOBILE_UA.test(navigator.userAgent);
}

/**
 * WhatsApp "share with any chat" link with a pre-filled message.
 *
 * On phones `whatsapp://send?text=` opens WhatsApp's share screen, where the
 * user can pick a friend or a group. On desktop `wa.me` opens WhatsApp Web.
 */
export function whatsappShareHref(text: string) {
  const encoded = encodeURIComponent(text);
  return isMobileWhatsApp()
    ? `whatsapp://send?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
