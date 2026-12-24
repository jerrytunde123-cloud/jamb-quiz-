-- ============================================================================
-- 003 · 4-subject JAMB mock attempts and weekly ranking awards
-- Run once on an existing database:  npm run db:migrate
-- ============================================================================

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
