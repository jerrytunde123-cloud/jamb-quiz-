-- ============================================================================
-- 005 · All-subject weekly ranking awards + wallet payout ledger
-- Run once on an existing database:  npm run db:migrate
--
-- Separate from the 4-subject mock weekly ranking tables (003-mock-weekly.sql),
-- which remain unchanged.
-- ============================================================================

-- Weekly top-five awards snapshot from individual subject quiz attempts.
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
CREATE INDEX IF NOT EXISTS idx_subject_weekly_awards_nick
  ON subject_weekly_awards(nickname_key);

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
CREATE INDEX IF NOT EXISTS idx_subject_weekly_payout_user
  ON subject_weekly_reward_payouts(user_id, created_at DESC);

-- Weekly board reads attempts by UTC week range.
CREATE INDEX IF NOT EXISTS idx_attempts_created_at ON attempts(created_at);
