/**
 * Weekly JAMB mock ranking.
 *
 * Every completed 4-subject mock is stored in `mock_attempts` with the Monday
 * (UTC) of its week as `week_key`. A learner's weekly score is their best mock
 * of the week; ties are broken by fastest time, then earliest submission.
 * The top three finishers each week earn points (30 / 20 / 10) which are
 * snapshotted in `weekly_awards` so past points survive week rollovers.
 *
 * Every query is defensive: a missing table or unreachable database returns
 * an empty ranking instead of breaking the dashboard.
 */
import { query, run, transaction } from "./turso";
import type {
  PastWeekWinner,
  WeeklyRanking,
  WeeklyStanding,
} from "./types";

export const MOCK_SUBJECT_COUNT = 4;
export const MOCK_SECONDS_PER_SUBJECT = 5 * 60;
export const MOCK_TOTAL_SECONDS = MOCK_SUBJECT_COUNT * MOCK_SECONDS_PER_SUBJECT;
/** Points awarded to the weekly 1st, 2nd and 3rd placed learners. */
export const WEEKLY_POINTS = [30, 20, 10] as const;

let ensurePromise: Promise<void> | null = null;

/** Create the mock/weekly tables on first use if the migration has not run. */
export async function ensureMockTables(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      await run(`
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
        )
      `);
      await run(
        `CREATE INDEX IF NOT EXISTS idx_mock_attempts_week ON mock_attempts(week_key, score DESC)`
      );
      await run(`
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
        )
      `);
      await run(
        `CREATE INDEX IF NOT EXISTS idx_weekly_awards_nick ON weekly_awards(nickname_key)`
      );
    })().catch((err) => {
      ensurePromise = null;
      throw err;
    });
  }
  return ensurePromise;
}

/** Case-insensitive identity used to group a learner's attempts. */
export function normalizeNicknameKey(nickname: string): string {
  return (nickname || "").trim().toLowerCase();
}

/** Monday (UTC) of the week containing `date`, formatted YYYY-MM-DD. */
export function getWeekKey(date: Date = new Date()): string {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  const day = d.getUTCDay(); // 0 = Sunday, 1 = Monday, ...
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** Human-readable label + bounds for a week key. */
export function getWeekInfo(weekKey: string): {
  weekKey: string;
  weekLabel: string;
  startDate: string;
  endDate: string;
} {
  const start = new Date(`${weekKey}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  const label = `${dateFormatter.format(start)} – ${dateFormatter.format(end)}, ${end.getUTCFullYear()}`;
  return {
    weekKey,
    weekLabel: label,
    startDate: weekKey,
    endDate: end.toISOString().slice(0, 10),
  };
}

interface RawAttempt {
  id: number;
  nickname: string;
  score: number;
  total: number;
  time_taken: number;
  created_at: string;
}

function percentOf(score: number, total: number): number {
  return total > 0 ? score / total : 0;
}

/** True when attempt `a` ranks above attempt `b`. */
function isBetterAttempt(a: RawAttempt, b: RawAttempt): boolean {
  const pctA = percentOf(a.score, a.total);
  const pctB = percentOf(b.score, b.total);
  if (pctA !== pctB) return pctA > pctB;
  if (a.time_taken !== b.time_taken) return a.time_taken < b.time_taken;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at;
  return a.id < b.id;
}

/**
 * Compute this week's standings from raw attempts.
 *
 * Each nickname (case-insensitive) appears once with their best mock of the
 * week. Returns an empty list when the week has no attempts.
 */
export async function computeWeekStandings(
  weekKey: string = getWeekKey()
): Promise<WeeklyStanding[]> {
  const rows = await query<RawAttempt>(
    `SELECT id, nickname, score, total, time_taken, created_at
       FROM mock_attempts
      WHERE week_key = ?
      ORDER BY id ASC`,
    [weekKey]
  );

  const bestByPlayer = new Map<string, RawAttempt>();
  for (const raw of rows) {
    const row: RawAttempt = {
      id: Number(raw.id),
      nickname: String(raw.nickname || "Anonymous").trim() || "Anonymous",
      score: Number(raw.score) || 0,
      total: Number(raw.total) || 0,
      time_taken: Number(raw.time_taken) || 0,
      created_at: String(raw.created_at || ""),
    };
    const key = normalizeNicknameKey(row.nickname) || "anonymous";
    const previous = bestByPlayer.get(key);
    if (!previous || isBetterAttempt(row, previous)) {
      bestByPlayer.set(key, row);
    }
  }

  const ordered = [...bestByPlayer.values()].sort((a, b) => {
    if (isBetterAttempt(a, b)) return -1;
    if (isBetterAttempt(b, a)) return 1;
    return a.nickname.localeCompare(b.nickname);
  });

  return ordered.map((row, i) => {
    const rank = i + 1;
    const points = rank <= WEEKLY_POINTS.length ? WEEKLY_POINTS[rank - 1] : 0;
    return {
      rank,
      nickname: row.nickname,
      score: row.score,
      total: row.total,
      percent: Math.round(percentOf(row.score, row.total) * 100),
      time_taken: row.time_taken,
      points,
      totalPoints: points,
      created_at: row.created_at,
    };
  });
}

/**
 * Recompute and persist the week's top-three awards snapshot.
 *
 * Called after every mock submission so weekly points for the current week
 * (and, once the week rolls over, the history) stay in sync with attempts.
 */
export async function refreshWeeklyAwards(
  weekKey: string = getWeekKey()
): Promise<WeeklyStanding[]> {
  const standings = await computeWeekStandings(weekKey);
  const top = standings.slice(0, WEEKLY_POINTS.length);

  const statements: { sql: string; args?: unknown[] }[] = [
    { sql: `DELETE FROM weekly_awards WHERE week_key = ?`, args: [weekKey] },
  ];
  for (const row of top) {
    statements.push({
      sql: `INSERT INTO weekly_awards
              (week_key, rank, nickname, nickname_key, score, total, points, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(week_key, rank) DO UPDATE SET
              nickname = excluded.nickname,
              nickname_key = excluded.nickname_key,
              score = excluded.score,
              total = excluded.total,
              points = excluded.points,
              updated_at = datetime('now')`,
      args: [
        weekKey,
        row.rank,
        row.nickname,
        normalizeNicknameKey(row.nickname),
        row.score,
        row.total,
        row.points,
      ],
    });
  }
  await transaction(statements);
  return standings;
}

async function getPastPointsMap(
  currentWeekKey: string
): Promise<Map<string, number>> {
  const rows = await query<{ nickname_key: string; points: number }>(
    `SELECT nickname_key, SUM(points) AS points
       FROM weekly_awards
      WHERE week_key <> ?
      GROUP BY nickname_key`,
    [currentWeekKey]
  );
  const map = new Map<string, number>();
  for (const row of rows) {
    map.set(String(row.nickname_key), Number(row.points) || 0);
  }
  return map;
}

function emptyRanking(weekKey: string): WeeklyRanking {
  const info = getWeekInfo(weekKey);
  return {
    ...info,
    standings: [],
    totalPlayers: 0,
    me: null,
    pointsTable: [...WEEKLY_POINTS],
  };
}

export interface WeeklyRankingOptions {
  nickname?: string | null;
  limit?: number;
}

/**
 * Current week's standings plus the requesting learner's own rank and
 * cumulative points. Falls back to an empty ranking if the database fails.
 */
export async function getWeeklyRanking(
  options: WeeklyRankingOptions = {}
): Promise<WeeklyRanking> {
  const weekKey = getWeekKey();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  try {
    await ensureMockTables();
    const standings = await computeWeekStandings(weekKey);
    const pastPoints = await getPastPointsMap(weekKey);

    const enriched: WeeklyStanding[] = standings.map((row) => {
      const key = normalizeNicknameKey(row.nickname);
      return {
        ...row,
        totalPoints: (pastPoints.get(key) ?? 0) + row.points,
      };
    });

    const wantedKey = normalizeNicknameKey(options.nickname || "");
    const me = wantedKey
      ? enriched.find((row) => normalizeNicknameKey(row.nickname) === wantedKey) ??
        null
      : null;

    return {
      ...getWeekInfo(weekKey),
      standings: enriched.slice(0, limit).map((row) => ({
        ...row,
        isMe: Boolean(wantedKey && normalizeNicknameKey(row.nickname) === wantedKey),
      })),
      totalPlayers: enriched.length,
      me: me
        ? {
            ...me,
            isMe: true,
          }
        : null,
      pointsTable: [...WEEKLY_POINTS],
    };
  } catch (err) {
    console.warn(
      "[weekly] ranking unavailable:",
      err instanceof Error ? err.message : err
    );
    return emptyRanking(weekKey);
  }
}

/** Compact payload for the home dashboard (shown to every visitor). */
export async function getWeeklyTopThree(): Promise<{
  weekKey: string;
  weekLabel: string;
  top: WeeklyStanding[];
  totalPlayers: number;
}> {
  const ranking = await getWeeklyRanking({ limit: 3 });
  return {
    weekKey: ranking.weekKey,
    weekLabel: ranking.weekLabel,
    top: ranking.standings.slice(0, 3),
    totalPlayers: ranking.totalPlayers,
  };
}

/** Winners from completed weeks, newest week first, for the weekly page. */
export async function getPastWeekWinners(
  limit = 12
): Promise<PastWeekWinner[]> {
  const currentWeek = getWeekKey();
  try {
    await ensureMockTables();
    const rows = await query<{
      week_key: string;
      rank: number;
      nickname: string;
      score: number;
      total: number;
      points: number;
    }>(
      `SELECT week_key, rank, nickname, score, total, points
         FROM weekly_awards
        WHERE week_key <> ?
        ORDER BY week_key DESC, rank ASC
        LIMIT ?`,
      [currentWeek, Math.min(Math.max(limit, 1), 60)]
    );
    return rows.map((row) => ({
      week_key: String(row.week_key),
      week_label: getWeekInfo(String(row.week_key)).weekLabel,
      rank: Number(row.rank),
      nickname: String(row.nickname),
      score: Number(row.score),
      total: Number(row.total),
      points: Number(row.points),
    }));
  } catch (err) {
    console.warn(
      "[weekly] past winners unavailable:",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}
