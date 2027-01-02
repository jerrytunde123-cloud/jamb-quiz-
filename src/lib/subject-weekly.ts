/**
 * All-subject weekly ranking.
 *
 * Separate from the 4-subject mock weekly ranking (src/lib/weekly.ts), which
 * stays untouched. Every single-subject quiz attempt in `attempts` counts:
 * a learner's weekly entry is their best attempt by percentage across all
 * subjects, with fastest time then earliest submission breaking ties.
 *
 * The top 5 of each completed week earn wallet prizes:
 * 1st–3rd ₦100 each, 4th–5th ₦50 each. Awards are snapshotted in
 * `subject_weekly_awards` so week rollovers do not lose winners.
 */
import { query, run, transaction } from "./turso";
import { getWeekInfo, getWeekKey, normalizeNicknameKey } from "./weekly";
import { SUBJECT_WEEKLY_WALLET_REWARDS_KOBO } from "./monetization-shared";
import type { SubjectWeeklyRanking, SubjectWeeklyStanding } from "./types";

let ensurePromise: Promise<void> | null = null;

/** Create the all-subject weekly tables on first use if migration has not run. */
export async function ensureSubjectWeeklyTables(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      await run(`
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
        )
      `);
      await run(
        `CREATE INDEX IF NOT EXISTS idx_subject_weekly_awards_nick
           ON subject_weekly_awards(nickname_key)`
      );
      await run(`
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
        )
      `);
      await run(
        `CREATE INDEX IF NOT EXISTS idx_subject_weekly_payout_user
           ON subject_weekly_reward_payouts(user_id, created_at DESC)`
      );
      await run(
        `CREATE INDEX IF NOT EXISTS idx_attempts_created_at ON attempts(created_at)`
      );
    })().catch((err) => {
      ensurePromise = null;
      throw err;
    });
  }
  return ensurePromise;
}

interface RawSubjectAttempt {
  id: number;
  subject: string;
  nickname: string;
  score: number;
  total: number;
  time_taken: number;
  created_at: string;
}

function percentOf(score: number, total: number): number {
  return total > 0 ? score / total : 0;
}

function isBetterAttempt(a: RawSubjectAttempt, b: RawSubjectAttempt): boolean {
  const pctA = percentOf(a.score, a.total);
  const pctB = percentOf(b.score, b.total);
  if (pctA !== pctB) return pctA > pctB;
  if (a.time_taken !== b.time_taken) return a.time_taken < b.time_taken;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at;
  return a.id < b.id;
}

/** UTC [start, end) timestamps for a week key (Monday YYYY-MM-DD). */
export function getSubjectWeekBounds(weekKey: string): {
  start: string;
  end: string;
} {
  const startDate = new Date(`${weekKey}T00:00:00Z`);
  const endDate = new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    start: `${weekKey} 00:00:00`,
    end: `${endDate.toISOString().slice(0, 10)} 00:00:00`,
  };
}

/**
 * Compute this week's all-subject standings from raw subject-quiz attempts.
 * Each nickname appears once with their best attempt across any subject.
 */
export async function computeSubjectWeekStandings(
  weekKey: string = getWeekKey()
): Promise<SubjectWeeklyStanding[]> {
  const { start, end } = getSubjectWeekBounds(weekKey);
  const rows = await query<RawSubjectAttempt>(
    `SELECT id, subject, nickname, score, total, time_taken, created_at
       FROM attempts
      WHERE created_at >= ? AND created_at < ?
      ORDER BY id ASC`,
    [start, end]
  );

  const bestByPlayer = new Map<string, RawSubjectAttempt>();
  for (const raw of rows) {
    const row: RawSubjectAttempt = {
      id: Number(raw.id),
      subject: String(raw.subject || ""),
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
    return {
      rank,
      nickname: row.nickname,
      subject: row.subject,
      score: row.score,
      total: row.total,
      percent: Math.round(percentOf(row.score, row.total) * 100),
      time_taken: row.time_taken,
      rewardKobo:
        rank <= SUBJECT_WEEKLY_WALLET_REWARDS_KOBO.length
          ? SUBJECT_WEEKLY_WALLET_REWARDS_KOBO[rank - 1]
          : 0,
      created_at: row.created_at,
    };
  });
}

/**
 * Recompute and persist the week's top-five subject awards snapshot.
 * Called after every subject quiz submission so completed weeks keep their
 * final winners for wallet payout processing.
 */
export async function refreshSubjectWeeklyAwards(
  weekKey: string = getWeekKey()
): Promise<SubjectWeeklyStanding[]> {
  await ensureSubjectWeeklyTables();
  const standings = await computeSubjectWeekStandings(weekKey);
  const top = standings.slice(0, SUBJECT_WEEKLY_WALLET_REWARDS_KOBO.length);

  const statements: { sql: string; args?: unknown[] }[] = [
    {
      sql: `DELETE FROM subject_weekly_awards WHERE week_key = ?`,
      args: [weekKey],
    },
  ];
  for (const row of top) {
    statements.push({
      sql: `INSERT INTO subject_weekly_awards
              (week_key, rank, nickname, nickname_key, subject, score, total,
               time_taken, reward_kobo, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(week_key, rank) DO UPDATE SET
              nickname = excluded.nickname,
              nickname_key = excluded.nickname_key,
              subject = excluded.subject,
              score = excluded.score,
              total = excluded.total,
              time_taken = excluded.time_taken,
              reward_kobo = excluded.reward_kobo,
              updated_at = datetime('now')`,
      args: [
        weekKey,
        row.rank,
        row.nickname,
        normalizeNicknameKey(row.nickname),
        row.subject,
        row.score,
        row.total,
        row.time_taken,
        row.rewardKobo,
      ],
    });
  }
  await transaction(statements);
  return standings;
}

function emptyRanking(weekKey: string): SubjectWeeklyRanking {
  const info = getWeekInfo(weekKey);
  return {
    ...info,
    standings: [],
    totalPlayers: 0,
    me: null,
    rewardsKobo: [...SUBJECT_WEEKLY_WALLET_REWARDS_KOBO],
  };
}

export interface SubjectWeeklyRankingOptions {
  nickname?: string | null;
  limit?: number;
}

/**
 * Current week's all-subject standings plus the requesting learner's rank.
 * Defensive: falls back to an empty ranking if the database fails.
 */
export async function getSubjectWeeklyRanking(
  options: SubjectWeeklyRankingOptions = {}
): Promise<SubjectWeeklyRanking> {
  const weekKey = getWeekKey();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  try {
    await ensureSubjectWeeklyTables();
    const standings = await computeSubjectWeekStandings(weekKey);

    const wantedKey = normalizeNicknameKey(options.nickname || "");
    const meStanding = wantedKey
      ? standings.find(
          (row) => normalizeNicknameKey(row.nickname) === wantedKey
        ) ?? null
      : null;

    return {
      ...getWeekInfo(weekKey),
      standings: standings.slice(0, limit).map((row) => ({
        ...row,
        isMe: Boolean(
          wantedKey && normalizeNicknameKey(row.nickname) === wantedKey
        ),
      })),
      totalPlayers: standings.length,
      me: meStanding ? { ...meStanding, isMe: true } : null,
      rewardsKobo: [...SUBJECT_WEEKLY_WALLET_REWARDS_KOBO],
    };
  } catch (err) {
    console.warn(
      "[subject-weekly] ranking unavailable:",
      err instanceof Error ? err.message : err
    );
    return emptyRanking(weekKey);
  }
}

/** Compact payload for the home dashboard (top 5, shown to every visitor). */
export async function getSubjectWeeklyTopFive(): Promise<{
  weekKey: string;
  weekLabel: string;
  top: SubjectWeeklyStanding[];
  totalPlayers: number;
}> {
  const ranking = await getSubjectWeeklyRanking({ limit: 5 });
  return {
    weekKey: ranking.weekKey,
    weekLabel: ranking.weekLabel,
    top: ranking.standings.slice(0, 5),
    totalPlayers: ranking.totalPlayers,
  };
}
