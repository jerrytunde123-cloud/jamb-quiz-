/**
 * Small sessionStorage helpers that let the gate survive a full page
 * navigation (for example when a channel link falls back to the WhatsApp web
 * page and the visitor then presses Back).
 *
 * Everything is scoped to the current tab via sessionStorage and expires
 * after a couple of hours so a stale gate does not appear days later.
 */

const GATE_SUBJECT_KEY = "jamb-quiz-gate-subject";
const GATE_CHANNELS_KEY = "jamb-quiz-gate-channels";
const MAX_AGE_MS = 2 * 60 * 60 * 1000;

export type StoredChannelStatus = "pending" | "done";
export type StoredChannelMap = Record<string, StoredChannelStatus>;

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function saveGateSubject(slug: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(
      GATE_SUBJECT_KEY,
      JSON.stringify({ slug, at: Date.now() })
    );
  } catch {
    /* ignore private-mode storage errors */
  }
}

export function loadGateSubject(): string | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(GATE_SUBJECT_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as { slug?: unknown; at?: unknown };
    const at = typeof parsed.at === "number" ? parsed.at : 0;
    if (
      typeof parsed.slug !== "string" ||
      !parsed.slug ||
      Date.now() - at > MAX_AGE_MS
    ) {
      storage.removeItem(GATE_SUBJECT_KEY);
      return null;
    }
    return parsed.slug;
  } catch {
    return null;
  }
}

export function clearGateSubject(): void {
  getStorage()?.removeItem(GATE_SUBJECT_KEY);
}

export function saveChannelStates(states: StoredChannelMap): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(GATE_CHANNELS_KEY, JSON.stringify(states));
  } catch {
    /* ignore private-mode storage errors */
  }
}

export function loadChannelStates(): StoredChannelMap {
  const storage = getStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(GATE_CHANNELS_KEY);
    if (!raw) return {};

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const result: StoredChannelMap = {};
    for (const [id, status] of Object.entries(parsed)) {
      if (status === "pending" || status === "done") result[id] = status;
    }
    return result;
  } catch {
    return {};
  }
}

export function clearChannelStates(): void {
  getStorage()?.removeItem(GATE_CHANNELS_KEY);
}
