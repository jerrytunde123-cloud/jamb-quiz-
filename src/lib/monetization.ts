/**
 * Monetization domain logic (server-only).
 *
 * - One free trial per local day across subject quizzes and full mock exams.
 * - ₦100 Day Pass (until next local midnight), ₦500 Weekly (7 days) and
 *   ₦1,500 Monthly (30 days) unlimited plans.
 * - Wallet with a ₦150 welcome bonus for every new learner, top-ups and plan
 *   purchases through Paystack (with a local test checkout when no key is set).
 * - Weekly top-3 wallet rewards: ₦300 / ₦200 / ₦100 paid once per completed
 *   week, idempotently.
 *
 * Wallet balances are stored in kobo. The `trg_wallet_tx_apply` trigger applies
 * every ledger insert to the wallet atomically, so a UNIQUE reference on
 * `wallet_transactions` is all that is needed to make credits/debits idempotent.
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { query, queryOne, run } from "./turso";
import { getConfiguredPublicBaseUrl } from "./public-url";
import {
  ensureMockTables,
  getWeekKey,
  normalizeNicknameKey,
} from "./weekly";
import {
  ensureSubjectWeeklyTables,
  getSubjectWeekBounds,
} from "./subject-weekly";
import {
  PLAN_DURATION_DAYS,
  PLAN_META,
  PLAN_PRICE_KOBO,
  PAYMENT_PURPOSES,
  SUBJECT_WEEKLY_WALLET_REWARDS_KOBO,
  TOPUP_MAX_KOBO,
  TOPUP_MIN_KOBO,
  WELCOME_BONUS_KOBO,
  WEEKLY_WALLET_REWARDS_KOBO,
  formatNaira,
  isPaymentPurpose,
  isPlanKind,
  planForPurpose,
  type AccountPass,
  type AccountProfile,
  type AccountTransaction,
  type PaymentPurpose,
  type PlanKind,
} from "./monetization-shared";

export {
  PLAN_DURATION_DAYS,
  PLAN_META,
  PLAN_PRICE_KOBO,
  SUBJECT_WEEKLY_WALLET_REWARDS_KOBO,
  TOPUP_MAX_KOBO,
  TOPUP_MIN_KOBO,
  WELCOME_BONUS_KOBO,
  WEEKLY_WALLET_REWARDS_KOBO,
};

export const APP_TIME_ZONE_OFFSET_RANGE = [-840, 840] as const;

export class PaymentError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status = 400,
    code = "PAYMENT_ERROR",
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "PaymentError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/* ------------------------------ DB setup ------------------------------ */

let ensurePromise: Promise<void> | null = null;

/** Create monetization tables/triggers on first use (migration fallback). */
export async function ensureMonetizationTables(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const tables = [
        `CREATE TABLE IF NOT EXISTS users (
          id           TEXT PRIMARY KEY,
          nickname     TEXT NOT NULL DEFAULT '',
          nickname_key TEXT NOT NULL DEFAULT '',
          email        TEXT NOT NULL DEFAULT '',
          created_at   TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE INDEX IF NOT EXISTS idx_users_nickname_key ON users(nickname_key)`,
        `CREATE TABLE IF NOT EXISTS wallets (
          user_id      TEXT PRIMARY KEY,
          balance_kobo INTEGER NOT NULL DEFAULT 0,
          updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE TABLE IF NOT EXISTS wallet_transactions (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id      TEXT NOT NULL,
          amount_kobo  INTEGER NOT NULL,
          type         TEXT NOT NULL,
          reference    TEXT NOT NULL UNIQUE,
          description  TEXT NOT NULL DEFAULT '',
          metadata     TEXT NOT NULL DEFAULT '{}',
          created_at   TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(user_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS payments (
          reference         TEXT PRIMARY KEY,
          user_id           TEXT NOT NULL,
          purpose           TEXT NOT NULL,
          plan_kind         TEXT NOT NULL DEFAULT '',
          amount_kobo       INTEGER NOT NULL,
          status            TEXT NOT NULL DEFAULT 'pending',
          provider          TEXT NOT NULL DEFAULT 'paystack',
          authorization_url TEXT NOT NULL DEFAULT '',
          access_code       TEXT NOT NULL DEFAULT '',
          metadata          TEXT NOT NULL DEFAULT '{}',
          paid_at           TEXT,
          created_at        TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS passes (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id           TEXT NOT NULL,
          kind              TEXT NOT NULL,
          starts_at         INTEGER NOT NULL,
          expires_at        INTEGER NOT NULL,
          source            TEXT NOT NULL DEFAULT 'paystack',
          payment_reference TEXT NOT NULL DEFAULT '',
          created_at        TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE INDEX IF NOT EXISTS idx_passes_user_expires ON passes(user_id, expires_at DESC)`,
        `CREATE TABLE IF NOT EXISTS daily_usage (
          user_id    TEXT NOT NULL,
          day_key    TEXT NOT NULL,
          kind       TEXT NOT NULL DEFAULT 'trial',
          ref        TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, day_key)
        )`,
        `CREATE TABLE IF NOT EXISTS weekly_reward_payouts (
          week_key     TEXT NOT NULL,
          rank         INTEGER NOT NULL,
          user_id      TEXT NOT NULL,
          nickname     TEXT NOT NULL DEFAULT '',
          nickname_key TEXT NOT NULL DEFAULT '',
          amount_kobo  INTEGER NOT NULL,
          reference    TEXT NOT NULL UNIQUE,
          created_at   TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (week_key, rank)
        )`,
        `CREATE INDEX IF NOT EXISTS idx_weekly_payout_user ON weekly_reward_payouts(user_id, created_at DESC)`,
        `CREATE TRIGGER IF NOT EXISTS trg_wallet_tx_apply
         AFTER INSERT ON wallet_transactions
         BEGIN
           UPDATE wallets
              SET balance_kobo = balance_kobo + NEW.amount_kobo,
                  updated_at = datetime('now')
            WHERE user_id = NEW.user_id;
         END`,
      ];
      for (const sql of tables) await run(sql);
    })().catch((err) => {
      ensurePromise = null;
      throw err;
    });
  }
  return ensurePromise;
}

/* ---------------------------- Date helpers ---------------------------- */

/** Clamp a JS `getTimezoneOffset()` value (minutes behind UTC) to a sane range. */
export function normalizeTzOffset(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-840, Math.min(840, Math.trunc(n)));
}

/** Local calendar day key (YYYY-MM-DD) for a UTC instant + tz offset. */
export function localDayKey(
  date: Date = new Date(),
  tzOffsetMinutes = 0
): string {
  const localMs = date.getTime() - tzOffsetMinutes * 60_000;
  return new Date(localMs).toISOString().slice(0, 10);
}

/** UTC epoch ms of the next local midnight for the given tz offset. */
export function nextLocalMidnightMs(
  date: Date = new Date(),
  tzOffsetMinutes = 0
): number {
  const localMs = date.getTime() - tzOffsetMinutes * 60_000;
  const local = new Date(localMs);
  const nextLocalMidnightPseudo = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() + 1
  );
  return nextLocalMidnightPseudo + tzOffsetMinutes * 60_000;
}

/* ------------------------------ DB rows ------------------------------ */

interface UserRow {
  id: string;
  nickname: string;
  nickname_key: string;
  email: string;
  created_at: string;
}

interface WalletRow {
  user_id: string;
  balance_kobo: number;
  updated_at: string;
}

interface PassRow {
  id: number;
  user_id: string;
  kind: string;
  starts_at: number;
  expires_at: number;
  source: string;
  payment_reference: string;
  created_at: string;
}

interface TransactionRow {
  id: number;
  user_id: string;
  amount_kobo: number;
  type: string;
  reference: string;
  description: string;
  metadata: string;
  created_at: string;
}

interface PaymentRow {
  reference: string;
  user_id: string;
  purpose: string;
  plan_kind: string;
  amount_kobo: number;
  status: string;
  provider: string;
  authorization_url: string;
  access_code: string;
  metadata: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

function safeJson<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function cleanNickname(raw: string | null | undefined): string {
  return (raw || "").trim().slice(0, 40);
}

/* ------------------------------ Paystack ------------------------------ */

export function getPaystackSecret(): string {
  return (process.env.PAYSTACK_SECRET_KEY || "").trim();
}

export function isPaystackConfigured(): boolean {
  return Boolean(getPaystackSecret());
}

const DEFAULT_PAYSTACK_CUSTOMER_EMAIL = "successacademy@gmail.com";

/**
 * Paystack requires a customer email on every checkout. All payments are for
 * Success Academy, so use one permanent academy email instead of exposing an
 * anonymous browser id. Override with PAYSTACK_CUSTOMER_EMAIL if needed.
 */
export function getPaystackCustomerEmail(): string {
  return (
    (process.env.PAYSTACK_CUSTOMER_EMAIL || "").trim() ||
    DEFAULT_PAYSTACK_CUSTOMER_EMAIL
  );
}

/**
 * Local/dev checkout simulation is enabled when no Paystack key is configured.
 * It is off in production unless PAYSTACK_TEST_MODE=1 is explicitly set.
 */
export function isPaystackTestMode(): boolean {
  if (isPaystackConfigured()) return false;
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.PAYSTACK_TEST_MODE === "1"
  );
}

function callbackBaseUrl(origin: string): string {
  const base = getConfiguredPublicBaseUrl() || origin || "http://localhost:3000";
  return base.replace(/\/+$/, "");
}

interface PaystackInitializeResponse {
  status?: boolean;
  message?: string;
  data?: {
    authorization_url?: string;
    access_code?: string;
    reference?: string;
  };
}

interface PaystackVerifyData {
  status?: string;
  amount?: number;
  currency?: string;
  channel?: string;
  paid_at?: string;
  reference?: string;
}

interface PaystackVerifyResponse {
  status?: boolean;
  message?: string;
  data?: PaystackVerifyData;
}

/* ------------------------------ Users/wallet ------------------------------ */

export async function ensureWallet(userId: string): Promise<void> {
  await ensureMonetizationTables();
  await run(
    `INSERT INTO wallets (user_id, balance_kobo, updated_at)
     VALUES (?, 0, datetime('now'))
     ON CONFLICT(user_id) DO NOTHING`,
    [userId]
  );
}

/**
 * Credit the wallet through the ledger. The trigger applies the balance, and
 * the UNIQUE reference makes retries idempotent (returns false if already
 * applied).
 */
export async function creditWallet(
  userId: string,
  amountKobo: number,
  type: string,
  reference: string,
  description: string,
  metadata = "{}"
): Promise<boolean> {
  const amount = Math.trunc(Number(amountKobo));
  if (!Number.isFinite(amount) || amount <= 0) return false;
  await ensureWallet(userId);
  const row = await queryOne<{ id: number }>(
    `INSERT INTO wallet_transactions
       (user_id, amount_kobo, type, reference, description, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(reference) DO NOTHING
     RETURNING id`,
    [userId, amount, type, reference, description, metadata]
  );
  return Boolean(row);
}

/**
 * Debit the wallet only when the balance covers it. The conditional INSERT and
 * the balance trigger make this safe against double-spends.
 */
export async function debitWallet(
  userId: string,
  amountKobo: number,
  type: string,
  reference: string,
  description: string,
  metadata = "{}"
): Promise<boolean> {
  const amount = Math.trunc(Number(amountKobo));
  if (!Number.isFinite(amount) || amount >= 0) return false;
  const required = Math.abs(amount);
  await ensureWallet(userId);
  const row = await queryOne<{ id: number }>(
    `INSERT INTO wallet_transactions
       (user_id, amount_kobo, type, reference, description, metadata, created_at)
     SELECT ?, ?, ?, ?, ?, ?, datetime('now')
      WHERE COALESCE((SELECT balance_kobo FROM wallets WHERE user_id = ?), 0) >= ?
     ON CONFLICT(reference) DO NOTHING
     RETURNING id`,
    [userId, amount, type, reference, description, metadata, userId, required]
  );
  return Boolean(row);
}

export async function getWalletBalanceKobo(userId: string): Promise<number> {
  await ensureWallet(userId);
  const row = await queryOne<{ balance_kobo: number }>(
    `SELECT balance_kobo FROM wallets WHERE user_id = ?`,
    [userId]
  );
  return Number(row?.balance_kobo ?? 0);
}

/**
 * Create the learner + wallet on first contact and grant the one-time ₦150
 * welcome bonus. Safe to call concurrently (idempotent ledger reference).
 */
export async function ensureUser(
  userId: string,
  rawNickname?: string | null
): Promise<{ created: boolean }> {
  await ensureMonetizationTables();
  const existing = await queryOne<{ id: string; nickname: string }>(
    `SELECT id, nickname FROM users WHERE id = ?`,
    [userId]
  );
  const nickname = cleanNickname(rawNickname);

  if (!existing) {
    await run(
      `INSERT INTO users (id, nickname, nickname_key, created_at, updated_at)
       VALUES (?, ?, ?, datetime('now'), datetime('now'))
       ON CONFLICT(id) DO NOTHING`,
      [userId, nickname, normalizeNicknameKey(nickname)]
    );
    await ensureWallet(userId);
    await creditWallet(
      userId,
      WELCOME_BONUS_KOBO,
      "welcome_bonus",
      `welcome_bonus:${userId}`,
      "Welcome bonus — free credit for your first quiz day"
    );
    return { created: true };
  }

  if (nickname && nickname !== existing.nickname) {
    await syncUserNickname(userId, nickname);
  }
  await ensureWallet(userId);
  return { created: false };
}

export async function syncUserNickname(
  userId: string,
  rawNickname: string | null | undefined
): Promise<void> {
  const nickname = cleanNickname(rawNickname);
  if (!nickname) return;
  try {
    await ensureMonetizationTables();
    const key = normalizeNicknameKey(nickname);
    const existing = await queryOne<{ id: string }>(
      `SELECT id FROM users WHERE id = ?`,
      [userId]
    );
    if (!existing) {
      await ensureUser(userId, nickname);
      return;
    }
    await run(
      `UPDATE users
          SET nickname = ?, nickname_key = ?, updated_at = datetime('now')
        WHERE id = ? AND (nickname <> ? OR nickname_key <> ?)`,
      [nickname, key, userId, nickname, key]
    );
  } catch (err) {
    console.warn(
      "[account] nickname sync failed:",
      err instanceof Error ? err.message : err
    );
  }
}

/* ----------------------------- Passes/access ----------------------------- */

function toAccountPass(row: PassRow): AccountPass {
  const kind: PlanKind = isPlanKind(row.kind) ? row.kind : "day";
  return {
    kind,
    label: PLAN_META[kind].label,
    startsAt: Number(row.starts_at),
    expiresAt: Number(row.expires_at),
    source: String(row.source || ""),
  };
}

export async function getActivePass(
  userId: string,
  nowMs: number = Date.now()
): Promise<PassRow | null> {
  return await queryOne<PassRow>(
    `SELECT * FROM passes
      WHERE user_id = ? AND expires_at > ?
      ORDER BY expires_at DESC
      LIMIT 1`,
    [userId, nowMs]
  );
}

export async function hasActivePass(
  userId: string,
  nowMs: number = Date.now()
): Promise<boolean> {
  return Boolean(await getActivePass(userId, nowMs));
}

/**
 * Add a pass for the learner.
 * - day: unlimited until the next local midnight (tz offset aware).
 * - week/month: 7/30 days, extending any active week/month pass.
 */
export async function grantPass(
  userId: string,
  kind: PlanKind,
  opts: {
    tzOffset: number;
    source: string;
    reference: string;
    now?: number;
  }
): Promise<AccountPass> {
  await ensureMonetizationTables();
  const nowMs = opts.now ?? Date.now();
  let startsAt = nowMs;
  let expiresAt: number;

  if (kind === "day") {
    expiresAt = nextLocalMidnightMs(new Date(nowMs), opts.tzOffset);
  } else {
    const durationMs = PLAN_DURATION_DAYS[kind] * 24 * 60 * 60 * 1000;
    const latest = await queryOne<{ expires: number | null }>(
      `SELECT MAX(expires_at) AS expires
         FROM passes
        WHERE user_id = ? AND kind IN ('week', 'month') AND expires_at > ?`,
      [userId, nowMs]
    );
    const base = Math.max(nowMs, Number(latest?.expires ?? 0) || 0);
    startsAt = base;
    expiresAt = base + durationMs;
  }

  await run(
    `INSERT INTO passes
       (user_id, kind, starts_at, expires_at, source, payment_reference, created_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
    [userId, kind, startsAt, expiresAt, opts.source, opts.reference]
  );

  return {
    kind,
    label: PLAN_META[kind].label,
    startsAt,
    expiresAt,
    source: opts.source,
  };
}

export type AccessKind = "quiz" | "mock";

export interface AccessReservation {
  allowed: boolean;
  access: "free_trial" | "unlimited" | "payment_required";
  dayKey: string;
  /** Only present when a free trial was consumed; pass to releaseFreeTrial. */
  freeToken?: string;
  pass?: AccountPass | null;
}

/**
 * Reserve access for a quiz/mock start.
 *
 * Active pass => unlimited (free trial untouched). Otherwise the first request
 * for the learner's local day consumes the one free trial atomically; later
 * requests in the same day require a pass. If question loading then fails, the
 * caller releases the reservation with `releaseFreeTrial`.
 */
export async function reserveAccess(
  userId: string,
  opts: { tzOffset?: unknown; kind: AccessKind }
): Promise<AccessReservation> {
  await ensureUser(userId);
  const tzOffset = normalizeTzOffset(opts.tzOffset);
  const nowMs = Date.now();
  const dayKey = localDayKey(new Date(nowMs), tzOffset);

  const active = await getActivePass(userId, nowMs);
  if (active) {
    return {
      allowed: true,
      access: "unlimited",
      dayKey,
      pass: toAccountPass(active),
    };
  }

  const token = randomUUID();
  await run(
    `INSERT INTO daily_usage (user_id, day_key, kind, ref, created_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, day_key) DO NOTHING`,
    [userId, dayKey, opts.kind, token]
  );
  const row = await queryOne<{ ref: string }>(
    `SELECT ref FROM daily_usage WHERE user_id = ? AND day_key = ?`,
    [userId, dayKey]
  );
  if (row && String(row.ref) === token) {
    return {
      allowed: true,
      access: "free_trial",
      dayKey,
      freeToken: token,
      pass: null,
    };
  }
  return { allowed: false, access: "payment_required", dayKey, pass: null };
}

/** Undo a free-trial reservation when the quiz could not be started. */
export async function releaseFreeTrial(
  userId: string,
  dayKey: string,
  token: string
): Promise<void> {
  if (!token) return;
  await run(
    `DELETE FROM daily_usage WHERE user_id = ? AND day_key = ? AND ref = ?`,
    [userId, dayKey, token]
  );
}

/* --------------------------- Weekly rewards --------------------------- */

interface WeeklyAwardRow {
  week_key: string;
  rank: number;
  nickname: string;
  nickname_key: string;
}

async function resolveRewardUserId(
  weekKey: string,
  nicknameKey: string
): Promise<string | null> {
  // Prefer the learner account that actually submitted the best attempt.
  const attempt = await queryOne<{ user_id: string }>(
    `SELECT user_id
       FROM mock_attempts
      WHERE week_key = ?
        AND LOWER(TRIM(nickname)) = ?
        AND user_id IS NOT NULL AND user_id <> ''
      ORDER BY (score * 1.0 / CASE WHEN total > 0 THEN total ELSE 1 END) DESC,
               time_taken ASC, created_at ASC, id ASC
      LIMIT 1`,
    [weekKey, nicknameKey]
  );
  if (attempt?.user_id) {
    const owner = await queryOne<{ id: string }>(
      `SELECT id FROM users WHERE id = ?`,
      [attempt.user_id]
    );
    if (owner) return owner.id;
  }

  // Fallback: the earliest learner who claimed that nickname.
  const canonical = await queryOne<{ id: string }>(
    `SELECT id FROM users
      WHERE nickname_key = ? AND nickname_key <> ''
      ORDER BY created_at ASC, id ASC
      LIMIT 1`,
    [nicknameKey]
  );
  return canonical?.id ?? null;
}

/**
 * Pay ₦300 / ₦200 / ₦100 to the top 3 of every completed week. Runs at most
 * once per (week, rank) thanks to `weekly_reward_payouts` and the ledger's
 * UNIQUE reference. Safe to call often (e.g. on account fetch/submission).
 */
export async function processPendingWeeklyRewards(
  maxWeeks = 12
): Promise<{ paid: number }> {
  await ensureMonetizationTables();
  try {
    await ensureMockTables();
  } catch (err) {
    console.warn(
      "[rewards] mock tables unavailable:",
      err instanceof Error ? err.message : err
    );
    return { paid: 0 };
  }

  const currentWeek = getWeekKey();
  const weeks = await query<{ week_key: string }>(
    `SELECT DISTINCT week_key
       FROM weekly_awards
      WHERE week_key < ?
      ORDER BY week_key DESC
      LIMIT ?`,
    [currentWeek, Math.min(Math.max(maxWeeks, 1), 52)]
  );

  let paid = 0;
  for (const { week_key: weekKey } of weeks) {
    const awards = await query<WeeklyAwardRow>(
      `SELECT week_key, rank, nickname, nickname_key
         FROM weekly_awards
        WHERE week_key = ? AND rank <= 3
        ORDER BY rank ASC`,
      [weekKey]
    );

    for (const award of awards) {
      const rank = Number(award.rank);
      const amountKobo = WEEKLY_WALLET_REWARDS_KOBO[rank - 1];
      if (!amountKobo) continue;

      const already = await queryOne<{ rank: number }>(
        `SELECT rank FROM weekly_reward_payouts WHERE week_key = ? AND rank = ?`,
        [weekKey, rank]
      );
      if (already) continue;

      const nicknameKey =
        String(award.nickname_key || "") ||
        normalizeNicknameKey(String(award.nickname || ""));
      if (!nicknameKey) continue;

      const userId = await resolveRewardUserId(weekKey, nicknameKey);
      if (!userId) continue;

      await ensureWallet(userId);
      const reference = `weekly_reward:${weekKey}:${rank}`;
      const credited = await creditWallet(
        userId,
        amountKobo,
        "weekly_reward",
        reference,
        `Weekly ranking #${rank} wallet reward (${weekKey})`,
        JSON.stringify({
          weekKey,
          rank,
          nickname: String(award.nickname || ""),
        })
      );

      await run(
        `INSERT INTO weekly_reward_payouts
           (week_key, rank, user_id, nickname, nickname_key, amount_kobo, reference, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(week_key, rank) DO NOTHING`,
        [
          weekKey,
          rank,
          userId,
          String(award.nickname || ""),
          nicknameKey,
          amountKobo,
          reference,
        ]
      );
      if (credited) paid++;
    }
  }
  return { paid };
}

/* ---------------------- All-subject weekly rewards ---------------------- */

interface SubjectWeeklyAwardRow {
  week_key: string;
  rank: number;
  nickname: string;
  nickname_key: string;
  subject: string;
}

async function resolveSubjectRewardUserId(
  weekKey: string,
  nicknameKey: string
): Promise<string | null> {
  const { start, end } = getSubjectWeekBounds(weekKey);
  // Prefer the learner account that actually submitted the best subject quiz.
  const attempt = await queryOne<{ user_id: string }>(
    `SELECT user_id
       FROM attempts
      WHERE created_at >= ? AND created_at < ?
        AND LOWER(TRIM(nickname)) = ?
        AND user_id IS NOT NULL AND user_id <> ''
      ORDER BY (score * 1.0 / CASE WHEN total > 0 THEN total ELSE 1 END) DESC,
               time_taken ASC, created_at ASC, id ASC
      LIMIT 1`,
    [start, end, nicknameKey]
  );
  if (attempt?.user_id) {
    const owner = await queryOne<{ id: string }>(
      `SELECT id FROM users WHERE id = ?`,
      [attempt.user_id]
    );
    if (owner) return owner.id;
  }

  // Fallback: the earliest learner who claimed that nickname.
  const canonical = await queryOne<{ id: string }>(
    `SELECT id FROM users
      WHERE nickname_key = ? AND nickname_key <> ''
      ORDER BY created_at ASC, id ASC
      LIMIT 1`,
    [nicknameKey]
  );
  return canonical?.id ?? null;
}

/**
 * Pay the top 5 of every completed all-subject week: 1st–3rd ₦100 each,
 * 4th–5th ₦50 each. Separate tables and ledger references keep this
 * independent of the 4-subject mock weekly rewards. Idempotent.
 */
export async function processPendingSubjectWeeklyRewards(
  maxWeeks = 12
): Promise<{ paid: number }> {
  await ensureMonetizationTables();
  try {
    await ensureSubjectWeeklyTables();
  } catch (err) {
    console.warn(
      "[rewards] subject weekly tables unavailable:",
      err instanceof Error ? err.message : err
    );
    return { paid: 0 };
  }

  const currentWeek = getWeekKey();
  const weeks = await query<{ week_key: string }>(
    `SELECT DISTINCT week_key
       FROM subject_weekly_awards
      WHERE week_key < ?
      ORDER BY week_key DESC
      LIMIT ?`,
    [currentWeek, Math.min(Math.max(maxWeeks, 1), 52)]
  );

  let paid = 0;
  for (const { week_key: weekKey } of weeks) {
    const awards = await query<SubjectWeeklyAwardRow>(
      `SELECT week_key, rank, nickname, nickname_key, subject
         FROM subject_weekly_awards
        WHERE week_key = ? AND rank <= ?
        ORDER BY rank ASC`,
      [weekKey, SUBJECT_WEEKLY_WALLET_REWARDS_KOBO.length]
    );

    for (const award of awards) {
      const rank = Number(award.rank);
      const amountKobo = SUBJECT_WEEKLY_WALLET_REWARDS_KOBO[rank - 1];
      if (!amountKobo) continue;

      const already = await queryOne<{ rank: number }>(
        `SELECT rank FROM subject_weekly_reward_payouts
          WHERE week_key = ? AND rank = ?`,
        [weekKey, rank]
      );
      if (already) continue;

      const nicknameKey =
        String(award.nickname_key || "") ||
        normalizeNicknameKey(String(award.nickname || ""));
      if (!nicknameKey) continue;

      const userId = await resolveSubjectRewardUserId(weekKey, nicknameKey);
      if (!userId) continue;

      await ensureWallet(userId);
      const reference = `subject_weekly_reward:${weekKey}:${rank}`;
      const credited = await creditWallet(
        userId,
        amountKobo,
        "subject_weekly_reward",
        reference,
        `All-subject weekly ranking #${rank} wallet reward (${weekKey})`,
        JSON.stringify({
          weekKey,
          rank,
          nickname: String(award.nickname || ""),
          subject: String(award.subject || ""),
        })
      );

      await run(
        `INSERT INTO subject_weekly_reward_payouts
           (week_key, rank, user_id, nickname, nickname_key, amount_kobo, reference, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(week_key, rank) DO NOTHING`,
        [
          weekKey,
          rank,
          userId,
          String(award.nickname || ""),
          nicknameKey,
          amountKobo,
          reference,
        ]
      );
      if (credited) paid++;
    }
  }
  return { paid };
}

/* ---------------------------- Account profile ---------------------------- */

export async function getAccountProfile(
  userId: string,
  opts: { tzOffset?: unknown; nickname?: string | null } = {}
): Promise<AccountProfile> {
  const tzOffset = normalizeTzOffset(opts.tzOffset);
  await ensureUser(userId, opts.nickname ?? "");

  try {
    await processPendingWeeklyRewards();
  } catch (err) {
    console.warn(
      "[account] weekly reward processing failed:",
      err instanceof Error ? err.message : err
    );
  }
  try {
    await processPendingSubjectWeeklyRewards();
  } catch (err) {
    console.warn(
      "[account] subject weekly reward processing failed:",
      err instanceof Error ? err.message : err
    );
  }

  await ensureWallet(userId);
  const nowMs = Date.now();
  const dayKey = localDayKey(new Date(nowMs), tzOffset);

  const [userRow, walletRow, activePassRow, usageRow, txRows] =
    await Promise.all([
      queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId]),
      queryOne<WalletRow>(
        `SELECT user_id, balance_kobo FROM wallets WHERE user_id = ?`,
        [userId]
      ),
      getActivePass(userId, nowMs),
      queryOne<{ ref: string; kind: string }>(
        `SELECT ref, kind FROM daily_usage WHERE user_id = ? AND day_key = ?`,
        [userId, dayKey]
      ),
      query<TransactionRow>(
        `SELECT id, user_id, amount_kobo, type, reference, description, metadata, created_at
           FROM wallet_transactions
          WHERE user_id = ?
          ORDER BY id DESC
          LIMIT 30`,
        [userId]
      ),
    ]);

  const activePass = activePassRow ? toAccountPass(activePassRow) : null;
  const transactions: AccountTransaction[] = txRows.map((row) => ({
    id: Number(row.id),
    amountKobo: Number(row.amount_kobo),
    type: String(row.type || ""),
    reference: String(row.reference || ""),
    description: String(row.description || ""),
    createdAt: String(row.created_at || ""),
  }));

  return {
    userId,
    nickname: String(userRow?.nickname || ""),
    balanceKobo: Number(walletRow?.balance_kobo ?? 0),
    dayKey,
    unlimited: Boolean(activePass),
    activePass,
    freeTrialAvailable: !usageRow,
    freeTrialUsed: Boolean(usageRow),
    pricesKobo: { ...PLAN_PRICE_KOBO },
    welcomeBonusKobo: WELCOME_BONUS_KOBO,
    weeklyRewardsKobo: [...WEEKLY_WALLET_REWARDS_KOBO],
    paymentProvider: {
      paystackConfigured: isPaystackConfigured(),
      testMode: isPaystackTestMode(),
    },
    transactions,
    serverNow: nowMs,
  };
}

/* -------------------------- Wallet plan purchase -------------------------- */

export async function purchasePlanWithWallet(
  userId: string,
  plan: PlanKind,
  tzOffsetInput?: unknown
): Promise<{ ok: true; pass: AccountPass; reference: string }> {
  await ensureUser(userId);
  const tzOffset = normalizeTzOffset(tzOffsetInput);
  const nowMs = Date.now();
  const priceKobo = PLAN_PRICE_KOBO[plan];

  if (plan === "day" && (await hasActivePass(userId, nowMs))) {
    throw new PaymentError(
      "You already have unlimited access right now.",
      409,
      "ALREADY_UNLIMITED"
    );
  }

  await ensureWallet(userId);
  const reference = `wallet_${plan}_${nowMs.toString(36)}_${randomUUID()
    .replace(/-/g, "")
    .slice(0, 10)}`;
  const ledgerType =
    plan === "day"
      ? "day_pass"
      : plan === "week"
      ? "weekly_pass"
      : "monthly_pass";
  const meta = PLAN_META[plan];
  const description = `${meta.label} — ${meta.description}`;

  const debited = await debitWallet(
    userId,
    -priceKobo,
    ledgerType,
    reference,
    description,
    JSON.stringify({ plan, provider: "wallet" })
  );
  if (!debited) {
    const balanceKobo = await getWalletBalanceKobo(userId);
    throw new PaymentError(
      "Insufficient wallet balance. Top up your wallet or pay with Paystack.",
      402,
      "INSUFFICIENT_FUNDS",
      { balanceKobo, priceKobo }
    );
  }

  let pass: AccountPass;
  try {
    pass = await grantPass(userId, plan, {
      tzOffset,
      source: "wallet",
      reference,
      now: nowMs,
    });
  } catch (err) {
    // Never keep a learner's money if the pass could not be activated.
    try {
      await creditWallet(
        userId,
        priceKobo,
        "refund",
        `${reference}:refund`,
        `Refund — ${meta.label} could not be activated`,
        JSON.stringify({ plan, refundOf: reference })
      );
    } catch (refundErr) {
      console.error(
        "[wallet] refund after failed pass activation failed:",
        refundErr instanceof Error ? refundErr.message : refundErr
      );
    }
    throw err;
  }
  return { ok: true, pass, reference };
}

/* ----------------------------- Paystack flow ----------------------------- */

export interface InitializePaymentResult {
  mode: "paystack" | "test";
  reference: string;
  authorizationUrl: string;
  amountKobo: number;
  purpose: PaymentPurpose;
}

export async function initializePayment(
  userId: string,
  input: {
    purpose: unknown;
    amountKobo?: unknown;
    tzOffset?: unknown;
  },
  opts: { origin: string }
): Promise<InitializePaymentResult> {
  if (!isPaymentPurpose(input.purpose)) {
    throw new PaymentError("Choose a valid payment purpose.", 400, "INVALID_PURPOSE");
  }
  const purpose = input.purpose;
  const tzOffset = normalizeTzOffset(input.tzOffset);

  await ensureUser(userId);
  const userRow = await queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId]);

  let amountKobo: number;
  let planKind: PlanKind | null = null;

  if (purpose === "wallet_topup") {
    const amount = Number(input.amountKobo);
    if (
      !Number.isInteger(amount) ||
      amount < TOPUP_MIN_KOBO ||
      amount > TOPUP_MAX_KOBO
    ) {
      throw new PaymentError(
        `Enter a top-up amount between ${formatNaira(TOPUP_MIN_KOBO)} and ${formatNaira(TOPUP_MAX_KOBO)}.`,
        400,
        "INVALID_AMOUNT"
      );
    }
    amountKobo = amount;
  } else {
    planKind = planForPurpose(purpose);
    if (!planKind) {
      throw new PaymentError("Unknown plan.", 400, "INVALID_PURPOSE");
    }
    amountKobo = PLAN_PRICE_KOBO[planKind];
    if (planKind === "day" && (await hasActivePass(userId))) {
      throw new PaymentError(
        "You already have unlimited access right now.",
        409,
        "ALREADY_UNLIMITED"
      );
    }
  }

  const paystackConfigured = isPaystackConfigured();
  const testMode = isPaystackTestMode();
  if (!paystackConfigured && !testMode) {
    throw new PaymentError(
      "Payments are not configured yet. Please try again shortly.",
      503,
      "PAYSTACK_NOT_CONFIGURED"
    );
  }

  const reference = `jamb-${purpose.replace(/_/g, "-")}-${Date.now().toString(
    36
  )}-${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  const metadata = JSON.stringify({
    userId,
    purpose,
    planKind,
    tzOffset,
    nickname: String(userRow?.nickname || ""),
  });
  const provider = paystackConfigured ? "paystack" : "test";
  const localCheckoutUrl = `/pay/${reference}`;

  await run(
    `INSERT INTO payments
       (reference, user_id, purpose, plan_kind, amount_kobo, status, provider,
        authorization_url, access_code, metadata, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, '', ?, datetime('now'), datetime('now'))`,
    [
      reference,
      userId,
      purpose,
      planKind ?? "",
      amountKobo,
      provider,
      paystackConfigured ? "" : localCheckoutUrl,
      metadata,
    ]
  );

  if (testMode) {
    return {
      mode: "test",
      reference,
      authorizationUrl: localCheckoutUrl,
      amountKobo,
      purpose,
    };
  }

  const secret = getPaystackSecret();
  // Permanent Success Academy customer email for the Paystack checkout.
  const email = getPaystackCustomerEmail();
  const callbackUrl = `${callbackBaseUrl(opts.origin)}/api/payments/callback?reference=${encodeURIComponent(
    reference
  )}`;

  let payload: PaystackInitializeResponse | null = null;
  try {
    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        amount: amountKobo,
        currency: "NGN",
        reference,
        callback_url: callbackUrl,
        metadata: {
          userId,
          purpose,
          planKind,
          tzOffset,
          reference,
        },
      }),
      cache: "no-store",
    });
    payload = (await res.json().catch(() => null)) as PaystackInitializeResponse | null;
    const authUrl = payload?.data?.authorization_url;
    if (!res.ok || !payload?.status || !authUrl) {
      throw new Error(payload?.message || `Paystack returned ${res.status}`);
    }
  } catch (err) {
    await run(
      `UPDATE payments SET status = 'failed', updated_at = datetime('now') WHERE reference = ?`,
      [reference]
    ).catch(() => {});
    throw new PaymentError(
      err instanceof Error
        ? `Could not start Paystack checkout: ${err.message}`
        : "Could not start Paystack checkout. Please try again.",
      502,
      "PAYSTACK_ERROR"
    );
  }

  const authorizationUrl = String(payload?.data?.authorization_url || "");
  const accessCode = String(payload?.data?.access_code || "");
  await run(
    `UPDATE payments
        SET authorization_url = ?, access_code = ?, updated_at = datetime('now')
      WHERE reference = ?`,
    [authorizationUrl, accessCode, reference]
  );

  return {
    mode: "paystack",
    reference,
    authorizationUrl,
    amountKobo,
    purpose,
  };
}

async function applyPaymentBenefit(payment: PaymentRow): Promise<void> {
  const meta = safeJson<{ tzOffset?: unknown }>(payment.metadata);
  const tzOffset = normalizeTzOffset(meta?.tzOffset);
  const purpose = payment.purpose as PaymentPurpose;
  const amountKobo = Number(payment.amount_kobo);

  if (purpose === "wallet_topup") {
    await ensureWallet(payment.user_id);
    await creditWallet(
      payment.user_id,
      amountKobo,
      "topup",
      `topup:${payment.reference}`,
      "Wallet top-up via Paystack",
      JSON.stringify({
        reference: payment.reference,
        provider: payment.provider,
      })
    );
    return;
  }

  const plan =
    planForPurpose(purpose) ??
    (isPlanKind(payment.plan_kind) ? payment.plan_kind : null);
  if (!plan) return;
  await ensureWallet(payment.user_id);
  await grantPass(payment.user_id, plan, {
    tzOffset,
    source: payment.provider === "test" ? "test" : "paystack",
    reference: payment.reference,
  });
}

export interface SettlePaymentResult {
  ok: boolean;
  alreadySettled?: boolean;
  reason?: string;
  payment?: PaymentRow;
}

/**
 * Mark a payment successful and apply its benefit (wallet top-up or pass).
 * The conditional UPDATE + ledger reference make this safe to retry from both
 * the Paystack callback and webhook.
 */
export async function settlePayment(
  reference: string,
  verification?: { providerStatus?: string; channel?: string }
): Promise<SettlePaymentResult> {
  await ensureMonetizationTables();
  const payment = await queryOne<PaymentRow>(
    `SELECT * FROM payments WHERE reference = ?`,
    [reference]
  );
  if (!payment) return { ok: false, reason: "not_found" };

  if (payment.status === "success") {
    return { ok: true, alreadySettled: true, payment };
  }

  const providerStatus = verification?.providerStatus;
  if (providerStatus && providerStatus !== "success") {
    if (["failed", "abandoned", "reversed"].includes(providerStatus)) {
      await run(
        `UPDATE payments
            SET status = ?, updated_at = datetime('now')
          WHERE reference = ? AND status = 'pending'`,
        [providerStatus, reference]
      );
    }
    return { ok: false, reason: providerStatus, payment };
  }

  if (payment.provider === "test" && !verification) {
    return { ok: false, reason: "test_payment_not_completed", payment };
  }

  const updated = await queryOne<{ reference: string }>(
    `UPDATE payments
        SET status = 'success', paid_at = datetime('now'), updated_at = datetime('now')
      WHERE reference = ? AND status = 'pending'
      RETURNING reference`,
    [reference]
  );

  if (!updated) {
    const latest = await queryOne<PaymentRow>(
      `SELECT * FROM payments WHERE reference = ?`,
      [reference]
    );
    if (latest?.status === "success") {
      return { ok: true, alreadySettled: true, payment: latest };
    }
    return { ok: false, reason: latest?.status || "not_pending", payment: latest ?? payment };
  }

  try {
    await applyPaymentBenefit(payment);
  } catch (err) {
    console.error(
      "[payments] could not apply benefit for",
      reference,
      err instanceof Error ? err.message : err
    );
    // Roll back to pending so callback/webhook retries can apply the benefit.
    await run(
      `UPDATE payments SET status = 'pending', paid_at = NULL, updated_at = datetime('now')
        WHERE reference = ? AND status = 'success'`,
      [reference]
    ).catch(() => {});
    throw err;
  }

  return {
    ok: true,
    alreadySettled: false,
    payment: { ...payment, status: "success" },
  };
}

/** Verify a Paystack transaction server-side and settle it. */
export async function verifyAndSettlePayment(
  reference: string
): Promise<SettlePaymentResult> {
  await ensureMonetizationTables();
  const payment = await queryOne<PaymentRow>(
    `SELECT * FROM payments WHERE reference = ?`,
    [reference]
  );
  if (!payment) return { ok: false, reason: "not_found" };
  if (payment.status === "success") {
    return { ok: true, alreadySettled: true, payment };
  }
  if (["failed", "abandoned", "reversed"].includes(payment.status)) {
    return { ok: false, reason: payment.status, payment };
  }
  if (payment.provider === "test") {
    return { ok: false, reason: "pending_test_payment", payment };
  }
  if (!isPaystackConfigured()) {
    return { ok: false, reason: "paystack_not_configured", payment };
  }

  const secret = getPaystackSecret();
  let data: PaystackVerifyData | null = null;
  try {
    const res = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: { Authorization: `Bearer ${secret}` },
        cache: "no-store",
      }
    );
    const payload = (await res.json().catch(() => null)) as PaystackVerifyResponse | null;
    if (!res.ok || !payload?.status || !payload.data) {
      throw new Error(payload?.message || `Paystack verify failed (${res.status})`);
    }
    data = payload.data;
  } catch (err) {
    throw new PaymentError(
      err instanceof Error
        ? `Could not verify payment: ${err.message}`
        : "Could not verify payment with Paystack.",
      502,
      "PAYSTACK_VERIFY_FAILED"
    );
  }

  const status = String(data.status || "").toLowerCase();
  if (status !== "success") {
    if (["failed", "abandoned", "reversed"].includes(status)) {
      await run(
        `UPDATE payments
            SET status = ?, updated_at = datetime('now')
          WHERE reference = ? AND status = 'pending'`,
        [status, reference]
      );
    }
    return { ok: false, reason: status || "not_successful", payment };
  }

  if (Number(data.amount) !== Number(payment.amount_kobo)) {
    console.warn(
      "[paystack] amount mismatch for",
      reference,
      data.amount,
      payment.amount_kobo
    );
    return { ok: false, reason: "amount_mismatch", payment };
  }
  if (data.currency && String(data.currency).toUpperCase() !== "NGN") {
    console.warn("[paystack] currency mismatch for", reference, data.currency);
    return { ok: false, reason: "currency_mismatch", payment };
  }

  return await settlePayment(reference, {
    providerStatus: "success",
    channel: data.channel,
  });
}

export interface TestCheckoutInfo {
  reference: string;
  purpose: PaymentPurpose;
  planKind: PlanKind | null;
  amountKobo: number;
  status: string;
}

/** Payment summary for the local test checkout page (test mode only). */
export async function getTestCheckout(
  reference: string
): Promise<TestCheckoutInfo | null> {
  if (!isPaystackTestMode()) return null;
  await ensureMonetizationTables();
  const payment = await queryOne<PaymentRow>(
    `SELECT * FROM payments WHERE reference = ? AND provider = 'test'`,
    [reference]
  );
  if (!payment) return null;
  const purpose = payment.purpose as PaymentPurpose;
  return {
    reference: payment.reference,
    purpose,
    planKind: isPlanKind(payment.plan_kind)
      ? payment.plan_kind
      : planForPurpose(purpose),
    amountKobo: Number(payment.amount_kobo),
    status: payment.status,
  };
}

/** Complete a simulated payment in local test mode. */
export async function completeTestPayment(
  reference: string
): Promise<SettlePaymentResult> {
  if (!isPaystackTestMode()) {
    throw new PaymentError(
      "Test checkout is only available in local test mode.",
      403,
      "TEST_MODE_DISABLED"
    );
  }
  await ensureMonetizationTables();
  const payment = await queryOne<PaymentRow>(
    `SELECT * FROM payments WHERE reference = ?`,
    [reference]
  );
  if (!payment) return { ok: false, reason: "not_found" };
  if (payment.provider !== "test") {
    return { ok: false, reason: "not_a_test_payment" };
  }
  return await settlePayment(reference, {
    providerStatus: "success",
    channel: "test",
  });
}

/** Validate a Paystack webhook signature (HMAC SHA512 of the raw body). */
export function isValidPaystackSignature(
  rawBody: string,
  signature: string,
  secret: string
): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest("hex");
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** All valid payment purposes, re-exported for route validation. */
export { PAYMENT_PURPOSES };
