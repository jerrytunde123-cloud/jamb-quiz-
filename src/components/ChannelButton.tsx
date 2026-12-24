"use client";

import type { Channel } from "@/lib/constants";
import { WhatsAppChannelLink } from "./WhatsAppChannelLink";

interface ChannelButtonProps {
  channel: Channel & {
    status: "idle" | "pending" | "done";
    secondsLeft: number;
  };
  onJoin: (channelId: Channel["id"]) => void;
}

/**
 * Individual channel button. Tracks the join and opens the WhatsApp app
 * chooser on phones (WhatsApp / WhatsApp Business / browser).
 */
export function ChannelButton({ channel, onJoin }: ChannelButtonProps) {
  const { id, label, icon, href, status, secondsLeft } = channel;
  const isDone = status === "done";
  const isPending = status === "pending";

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (isPending) {
      e.preventDefault();
      return;
    }
    // Joined channels stay clickable so visitors can reopen the channel to
    // rejoin or check their membership.
    if (!isDone) onJoin(id);
    // WhatsAppChannelLink opens its app chooser after this handler.
  };

  return (
    <WhatsAppChannelLink
      id={id + "Btn"}
      className={`btn-wa ${isDone ? "done" : ""} ${isPending ? "pending" : ""}`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleClick}
      ariaLabel={isDone ? `Open ${label} again` : `Join ${label}`}
      ariaDisabled={isPending}
      title={isDone ? `Open ${label} again` : undefined}
    >
      <i className={icon} aria-hidden="true" />
      <span>{label}</span>
      {isPending && secondsLeft > 0 ? (
        <span className="ch-timer" aria-live="polite">
          {secondsLeft}s
        </span>
      ) : isDone ? (
        <span className="ch-timer" aria-label="Joined">
          ✓
        </span>
      ) : null}
    </WhatsAppChannelLink>
  );
}