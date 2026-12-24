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
