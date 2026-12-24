/**
 * Gate persistence helpers.
 *
 * - sessionStorage keeps in-progress join state across a full page navigation
 *   (e.g. when a channel link falls back to WhatsApp web and the visitor then
 *   presses Back).
 * - localStorage remembers the daily unlock: once a visitor completes the gate
 *   (joins both channels + Continue/Telegram + nickname) all quizzes and mock
 *   exams stay unlocked for the rest of that local calendar day. The next day
 *   the gate must be completed again.
 */

const GATE_SUBJECT_KEY = "jamb-quiz-gate-subject";
const GATE_CHANNELS_KEY = "jamb-quiz-gate-channels";
const MOCK_GATE_EXTRAS_KEY = "jamb-quiz-mock-gate-extras";
const DAILY_UNLOCK_KEY = "jamb-quiz-daily-unlock";
const MAX_AGE_MS = 2 * 60 * 60 * 1000;

/** Sentinel stored by the mock exam gate (not a real subject slug). */
export const MOCK_GATE_SLUG = "mock";

export type StoredChannelStatus = "pending" | "done";
export type StoredChannelMap = Record<string, StoredChannelStatus>;

interface StoredChannelsEnvelope {
  date: string;
  states: StoredChannelMap;
}

interface StoredDailyUnlock {
  date?: unknown;
  at?: unknown;
}

/** Local calendar day key (`YYYY-MM-DD`), used for daily gate resets. */
export function getLocalDayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function getPersistentStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** True when the visitor already completed the gate today. */
export function hasDailyUnlock(): boolean {
  const storage = getPersistentStorage();
  if (!storage) return false;
  try {
    const raw = storage.getItem(DAILY_UNLOCK_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as StoredDailyUnlock;
    if (parsed.date === getLocalDayKey()) return true;
    // Expired from a previous day - remove so tomorrow starts clean.
    storage.removeItem(DAILY_UNLOCK_KEY);
    return false;
  } catch {
    return false;
  }
}

/** Unlock every quiz/mock gate until the local day ends. */
export function markDailyUnlock(): void {
  const storage = getPersistentStorage();
  if (!storage) return;
  try {
    storage.setItem(
      DAILY_UNLOCK_KEY,
      JSON.stringify({ date: getLocalDayKey(), at: Date.now() })
    );
  } catch {
    /* ignore private-mode storage errors */
  }
}

export function clearDailyUnlock(): void {
  try {
    getPersistentStorage()?.removeItem(DAILY_UNLOCK_KEY);
  } catch {
    /* ignore storage errors */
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

function sanitizeChannelMap(value: unknown): StoredChannelMap {
  const result: StoredChannelMap = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return result;
  }
  for (const [id, status] of Object.entries(value)) {
    if (status === "pending" || status === "done") result[id] = status;
  }
  return result;
}

export function saveChannelStates(states: StoredChannelMap): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const envelope: StoredChannelsEnvelope = {
      date: getLocalDayKey(),
      states,
    };
    storage.setItem(GATE_CHANNELS_KEY, JSON.stringify(envelope));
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

    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      "date" in parsed &&
      "states" in parsed
    ) {
      const envelope = parsed as { date?: unknown; states?: unknown };
      if (envelope.date !== getLocalDayKey()) {
        // A new day: channel joins must be repeated fresh.
        storage.removeItem(GATE_CHANNELS_KEY);
        return {};
      }
      return sanitizeChannelMap(envelope.states);
    }

    // Legacy plain-map value from an older tab: keep it for today, then the
    // next save writes a dated envelope.
    return sanitizeChannelMap(parsed);
  } catch {
    return {};
  }
}

export function clearChannelStates(): void {
  getStorage()?.removeItem(GATE_CHANNELS_KEY);
}

/**
 * Remember the three optional subjects chosen for a mock exam so returning
 * from a channel link restores the exact selection + unlock gate.
 */
export function saveMockGateExtras(slugs: string[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(MOCK_GATE_EXTRAS_KEY, JSON.stringify(slugs));
  } catch {
    /* ignore private-mode storage errors */
  }
}

export function loadMockGateExtras(): string[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(MOCK_GATE_EXTRAS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (slug): slug is string => typeof slug === "string" && slug.length > 0
    );
  } catch {
    return [];
  }
}

export function clearMockGateExtras(): void {
  getStorage()?.removeItem(MOCK_GATE_EXTRAS_KEY);
}
