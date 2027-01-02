-- ============================================================================
-- JAMB Quiz · Turso schema
-- Run with:  npm run db:push
--
-- Questions are NOT stored here. They come from the UTME Lab question API
-- (src/lib/utmelab.ts) when an attempt starts; only quiz sessions, graded
-- attempts, likes and comments live in this database.
-- ============================================================================

-- In-flight quiz sessions (server-side, so answers can never be forged) -----
-- `answer_key` is captured from the API at quiz start as
-- { "answers": { questionId: index }, "optionCounts": { questionId: n } }
-- and never leaves the server. `subject` is the API slug, `subject_name` its
-- display label.
CREATE TABLE IF NOT EXISTS sessions (
  session_id   TEXT PRIMARY KEY,
  subject      TEXT NOT NULL,
  subject_name TEXT NOT NULL DEFAULT '',
  answer_key   TEXT NOT NULL,
  used         INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_subject ON sessions(subject);

-- Graded attempts -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  subject    TEXT NOT NULL,
  score      INTEGER NOT NULL,
  total      INTEGER NOT NULL,
  time_taken INTEGER NOT NULL DEFAULT 0,
  nickname   TEXT NOT NULL DEFAULT 'Anonymous',
  user_id    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_attempts_subject ON attempts(subject, score DESC);

-- Per-subject like counter --------------------------------------------------
CREATE TABLE IF NOT EXISTS likes (
  subject TEXT PRIMARY KEY,
  count   INTEGER NOT NULL DEFAULT 0
);

-- Comments -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  subject    TEXT,
  name       TEXT NOT NULL DEFAULT 'Guest',
  message    TEXT NOT NULL,
  user_id    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_comments_subject ON comments(subject, created_at DESC);

-- Persistent application cache (subjects catalog, passages, etc.) -----------
CREATE TABLE IF NOT EXISTS app_cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Website traffic (recorded from the browser on each page visit) -------------
CREATE TABLE IF NOT EXISTS page_views (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  path       TEXT NOT NULL,
  referrer   TEXT,
  visitor_id TEXT,
  session_id TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at);
CREATE INDEX IF NOT EXISTS idx_page_views_visitor ON page_views(visitor_id);

-- Share button clicks (WhatsApp / Telegram / copied links) -------------------
CREATE TABLE IF NOT EXISTS shares (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  platform   TEXT NOT NULL DEFAULT 'whatsapp',
  subject    TEXT,
  kind       TEXT NOT NULL DEFAULT 'subject',
  message    TEXT,
  visitor_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_shares_created ON shares(created_at);
CREATE INDEX IF NOT EXISTS idx_shares_platform ON shares(platform, created_at DESC);

-- 4-subject JAMB mock attempts (Use of English + 3 subjects, 20 minutes) -----
-- `subjects` is a JSON array of per-subject scores:
-- [{ "slug": "...", "name": "...", "score": 10, "total": 15 }]
-- `week_key` is the Monday (UTC) of the attempt's ranking week.
CREATE TABLE IF NOT EXISTS mock_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname   TEXT NOT NULL DEFAULT 'Anonymous',
  user_id    TEXT,
  score      INTEGER NOT NULL,
  total      INTEGER NOT NULL,
  time_taken INTEGER NOT NULL DEFAULT 0,
  subjects   TEXT NOT NULL DEFAULT '[]',
  week_key   TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mock_attempts_week ON mock_attempts(week_key, score DESC);

-- Weekly top-3 awards snapshot (points: 1st 30, 2nd 20, 3rd 10) --------------
CREATE TABLE IF NOT EXISTS weekly_awards (
  week_key     TEXT NOT NULL,
  rank         INTEGER NOT NULL,
  nickname     TEXT NOT NULL,
  nickname_key TEXT NOT NULL,
  score        INTEGER NOT NULL,
  total        INTEGER NOT NULL,
  points       INTEGER NOT NULL,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (week_key, rank)
);
CREATE INDEX IF NOT EXISTS idx_weekly_awards_nick ON weekly_awards(nickname_key);

-- All-subject weekly top-five awards snapshot (separate from mock ranking) ----
CREATE TABLE IF NOT EXISTS subject_weekly_awards (
  week_key     TEXT NOT NULL,
  rank         INTEGER NOT NULL,
  nickname     TEXT NOT NULL,
  nickname_key TEXT NOT NULL,
  subject      TEXT NOT NULL DEFAULT '',
  score        INTEGER NOT NULL,
  total        INTEGER NOT NULL,
  time_taken   INTEGER NOT NULL DEFAULT 0,
  reward_kobo  INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (week_key, rank)
);
CREATE INDEX IF NOT EXISTS idx_subject_weekly_awards_nick ON subject_weekly_awards(nickname_key);

-- Monetization ---------------------------------------------------------------
-- Learner accounts are anonymous browser profiles identified by the `jamb_uid`
-- cookie. Wallets, passes and ledger entries hang off these ids. Balances and
-- prices are stored in kobo (₦1 = 100 kobo).

CREATE TABLE IF NOT EXISTS users (
  id           TEXT PRIMARY KEY,
  nickname     TEXT NOT NULL DEFAULT '',
  nickname_key TEXT NOT NULL DEFAULT '',
  email        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_users_nickname_key ON users(nickname_key);

CREATE TABLE IF NOT EXISTS wallets (
  user_id      TEXT PRIMARY KEY,
  balance_kobo INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Immutable ledger. The trg_wallet_tx_apply trigger (created at runtime by
-- ensureMonetizationTables) applies every inserted amount to `wallets`.
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT NOT NULL,
  amount_kobo  INTEGER NOT NULL,
  type         TEXT NOT NULL,
  reference    TEXT NOT NULL UNIQUE,
  description  TEXT NOT NULL DEFAULT '',
  metadata     TEXT NOT NULL DEFAULT '{}',
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(user_id, created_at DESC);

-- Paystack (or local test) payment intents: wallet top-ups and plan purchases.
CREATE TABLE IF NOT EXISTS payments (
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
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC);

-- Active unlimited passes: day (until next local midnight), week (7 days),
-- month (30 days). `expires_at` is UTC epoch milliseconds.
CREATE TABLE IF NOT EXISTS passes (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           TEXT NOT NULL,
  kind              TEXT NOT NULL,
  starts_at         INTEGER NOT NULL,
  expires_at        INTEGER NOT NULL,
  source            TEXT NOT NULL DEFAULT 'paystack',
  payment_reference TEXT NOT NULL DEFAULT '',
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_passes_user_expires ON passes(user_id, expires_at DESC);

-- One free trial per learner per local day across subject quiz and mock exam.
CREATE TABLE IF NOT EXISTS daily_usage (
  user_id    TEXT NOT NULL,
  day_key    TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'trial',
  ref        TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day_key)
);

-- Idempotency ledger for weekly ranking wallet rewards (₦300 / ₦200 / ₦100).
CREATE TABLE IF NOT EXISTS weekly_reward_payouts (
  week_key     TEXT NOT NULL,
  rank         INTEGER NOT NULL,
  user_id      TEXT NOT NULL,
  nickname     TEXT NOT NULL DEFAULT '',
  nickname_key TEXT NOT NULL DEFAULT '',
  amount_kobo  INTEGER NOT NULL,
  reference    TEXT NOT NULL UNIQUE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (week_key, rank)
);
CREATE INDEX IF NOT EXISTS idx_weekly_payout_user ON weekly_reward_payouts(user_id, created_at DESC);

-- Idempotency ledger for all-subject weekly wallet rewards
-- (1st-3rd ₦100 each, 4th-5th ₦50 each).
CREATE TABLE IF NOT EXISTS subject_weekly_reward_payouts (
  week_key     TEXT NOT NULL,
  rank         INTEGER NOT NULL,
  user_id      TEXT NOT NULL,
  nickname     TEXT NOT NULL DEFAULT '',
  nickname_key TEXT NOT NULL DEFAULT '',
  amount_kobo  INTEGER NOT NULL,
  reference    TEXT NOT NULL UNIQUE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (week_key, rank)
);
CREATE INDEX IF NOT EXISTS idx_subject_weekly_payout_user ON subject_weekly_reward_payouts(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_attempts_created_at ON attempts(created_at);
