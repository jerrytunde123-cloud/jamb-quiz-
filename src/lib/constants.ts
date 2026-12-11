export const CHANNELS = [
  {
    id: "ch1",
    label: "Join Main Channel",
    icon: "fab fa-whatsapp",
    href: "https://whatsapp.com/channel/0029Vb8Whka2P59oetvhwN3B",
    deepLinkCode: "0029Vb8Whka2P59oetvhwN3B",
  },
  {
    id: "ch2",
    label: "JAMB UTME",
    icon: "fab fa-whatsapp",
    href: "https://whatsapp.com/channel/0029VbDTOmB1t90jcv9gLf0q",
    deepLinkCode: "0029VbDTOmB1t90jcv9gLf0q",
  },
] as const;

export const OPTIONAL_CHANNEL = {
  label: "2027 JAMBITES",
  href: "https://whatsapp.com/channel/0029VbCwT4KAojYzRNFvpT1h",
  deepLinkCode: "0029VbCwT4KAojYzRNFvpT1h",
} as const;

export type ChannelId = (typeof CHANNELS)[number]["id"];
export type Channel = (typeof CHANNELS)[number];

/**
 * Community channel opened by the hidden link attached to the
 * "Continue to Quiz" button. Users are taken here to join Telegram before
 * the quiz unlocks.
 */
export const TELEGRAM_CHANNEL = {
  label: "Join Telegram Channel",
  href: "https://t.me/freewassceditto",
} as const;
