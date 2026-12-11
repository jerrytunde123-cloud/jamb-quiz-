"use client";

import { useCallback } from "react";
import { whatsappShareHref } from "@/lib/whatsapp";

interface ShareOptions {
  subjectName: string;
  subjectSlug: string;
  customText?: string;
}

function defaultMessage(subjectName: string, url: string) {
  return (
    `Are you a JAMB aspirant? 📚 Practice real JAMB 2027 ${subjectName} questions ` +
    `on UTME LAB and share the good news with your friends! 🔥\n\n👉 ${url}`
  );
}

/**
 * Hook for generating WhatsApp share links.
 *
 * On phones we use the `whatsapp://send?text=` scheme. Unlike `wa.me`, this
 * opens WhatsApp's share screen where the user can pick a friend *or a group*
 * and the message is already filled in. On desktop we fall back to `wa.me`.
 */
export function useWhatsAppShare({
  subjectName,
  subjectSlug,
  customText,
}: ShareOptions) {
  const shareText = useCallback(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/s/${encodeURIComponent(subjectSlug)}`;
    return customText ?? defaultMessage(subjectName, url);
  }, [subjectName, subjectSlug, customText]);

  const shareUrl = useCallback(
    () => whatsappShareHref(shareText()),
    [shareText]
  );

  return { shareText, shareUrl };
}
