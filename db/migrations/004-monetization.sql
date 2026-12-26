-- ============================================================================
-- 004 · Monetization: wallets, Paystack payments, passes, daily free trials
--       and weekly ranking wallet rewards
-- Run once on an existing database:  npm run db:migrate
-- Fresh databases only need `npm run db:push`.
--
-- Note: the `trg_wallet_tx_apply` wallet trigger is created lazily at runtime
-- (and by `ensureMonetizationTables`) because it contains a BEGIN...END block.
-- ============================================================================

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

CREATE TABLE IF NOT EXISTS daily_usage (
  user_id    TEXT NOT NULL,
  day_key    TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'trial',
  ref        TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day_key)
);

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
