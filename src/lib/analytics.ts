/**
 * Lightweight first-party analytics: page views and share-button clicks.
 *
 * Nothing here trusts the client for anything important — these are display
 * counters for the admin dashboard. Every query is defensive so a missing
 * table or a temporarily unreachable database never breaks the site.
 */
import { query, run } from "./turso";

/** Our own views are noise; the tracker skips these prefixes. */
const IGNORED_PATH_PREFIXES = ["/admin", "/api", "/_next"];

/** Common crawler / link-preview user agents, excluded from traffic counts. */
const BOT_UA = /bot|crawler|spider|headless|preview|facebookexternalhit|slackbot|twitterbot|linkedinbot|discordbot/i;

const MAX_PATH_LENGTH = 300;
const MAX_SHARE_MESSAGE_LENGTH = 800;

let ensurePromise: Promise<void> | null = null;

/**
 * Create the analytics tables on first use so a deployment works even if the
 * migration has not been run yet. The promise is cached per server process.
 */
export async function ensureAnalyticsTables(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      await run(`
        CREATE TABLE IF NOT EXISTS page_views (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          path       TEXT NOT NULL,
          referrer   TEXT,
          visitor_id TEXT,
          session_id TEXT,
          user_agent TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);
      await run(
        `CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at)`
      );
      await run(
        `CREATE INDEX IF NOT EXISTS idx_page_views_visitor ON page_views(visitor_id)`
      );
      await run(`
        CREATE TABLE IF NOT EXISTS shares (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          platform   TEXT NOT NULL DEFAULT 'whatsapp',
          subject    TEXT,
          kind       TEXT NOT NULL DEFAULT 'subject',
          message    TEXT,
          visitor_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);
      await run(
        `CREATE INDEX IF NOT EXISTS idx_shares_created ON shares(created_at)`
      );
      await run(
        `CREATE INDEX IF NOT EXISTS idx_shares_platform ON shares(platform, created_at DESC)`
      );
    })().catch((err) => {
      // Allow a later request to retry after a transient database failure.
      ensurePromise = null;
      throw err;
    });
  }
  return ensurePromise;
}

export interface PageViewInput {
  path: string;
  referrer?: string | null;
  visitorId?: string | null;
  sessionId?: string | null;
  userAgent?: string | null;
}

function cleanPath(path: string): string {
  const raw = (path || "/").split("?")[0].split("#")[0];
  return (raw || "/").slice(0, MAX_PATH_LENGTH);
}

function isIgnoredPath(path: string): boolean {
  return IGNORED_PATH_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
}

/** Record a single page view. Failures are logged, never surfaced. */
export async function recordPageView(input: PageViewInput): Promise<void> {
  const path = cleanPath(input.path);
  if (isIgnoredPath(path)) return;
  if (BOT_UA.test(input.userAgent || "")) return;

  try {
    await ensureAnalyticsTables();
    await run(
      `INSERT INTO page_views (path, referrer, visitor_id, session_id, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))`,
      [
        path,
        (input.referrer || "").slice(0, 500),
        (input.visitorId || "").slice(0, 80),
        (input.sessionId || "").slice(0, 80),
        (input.userAgent || "").slice(0, 500),
      ]
    );
  } catch (err) {
    console.error(
      "[analytics] page view failed:",
      err instanceof Error ? err.message : err
    );
  }
}

export interface ShareInput {
  platform: string;
  subject?: string | null;
  kind?: string | null;
  message?: string | null;
  visitorId?: string | null;
}

/** Record a share-button click. */
export async function recordShare(input: ShareInput): Promise<void> {
  try {
    await ensureAnalyticsTables();
    await run(
      `INSERT INTO shares (platform, subject, kind, message, visitor_id, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))`,
      [
        (input.platform || "whatsapp").slice(0, 30),
        (input.subject || "").slice(0, 120),
        (input.kind || "subject").slice(0, 30),
        (input.message || "").slice(0, MAX_SHARE_MESSAGE_LENGTH),
        (input.visitorId || "").slice(0, 80),
      ]
    );
  } catch (err) {
    console.error(
      "[analytics] share failed:",
      err instanceof Error ? err.message : err
    );
  }
}

interface TrafficRow {
  views: number;
  visitors: number;
}

interface DailyRow {
  day: string;
  views: number;
  visitors: number;
}

export interface DailyTraffic {
  date: string;
  views: number;
  visitors: number;
}

export interface TrafficStats {
  totalViews: number;
  uniqueVisitors: number;
  viewsToday: number;
  visitorsToday: number;
  views7: number;
  visitors7: number;
  views30: number;
  visitors30: number;
  daily: DailyTraffic[];
  topPages: Array<{ path: string; views: number }>;
}

const EMPTY_TRAFFIC: TrafficStats = {
  totalViews: 0,
  uniqueVisitors: 0,
  viewsToday: 0,
  visitorsToday: 0,
  views7: 0,
  visitors7: 0,
  views30: 0,
  visitors30: 0,
  daily: [],
  topPages: [],
};

function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Fill in zero-traffic days so the chart/table always shows a calendar. */
function buildDailySeries(rows: DailyRow[], days = 30): DailyTraffic[] {
  const byDay = new Map<string, DailyTraffic>();
  for (const row of rows) {
    byDay.set(String(row.day), {
      date: String(row.day),
      views: Number(row.views ?? 0),
      visitors: Number(row.visitors ?? 0),
    });
  }

  const now = new Date();
  const series: DailyTraffic[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset)
    );
    const key = utcDayKey(date);
    series.push(
      byDay.get(key) ?? { date: key, views: 0, visitors: 0 }
    );
  }
  return series;
}

/** Traffic totals plus a 30-day daily series and the busiest pages. */
export async function getTrafficStats(): Promise<TrafficStats> {
  try {
    await ensureAnalyticsTables();

    const [overall, today, week, month, dailyRows, topPages] = await Promise.all([
      query<TrafficRow>(
        `SELECT COUNT(*) AS views,
                COUNT(DISTINCT CASE WHEN visitor_id <> '' THEN visitor_id END) AS visitors
           FROM page_views`
      ),
      query<TrafficRow>(
        `SELECT COUNT(*) AS views,
                COUNT(DISTINCT CASE WHEN visitor_id <> '' THEN visitor_id END) AS visitors
           FROM page_views
          WHERE date(created_at) = date('now')`
      ),
      query<TrafficRow>(
        `SELECT COUNT(*) AS views,
                COUNT(DISTINCT CASE WHEN visitor_id <> '' THEN visitor_id END) AS visitors
           FROM page_views
          WHERE date(created_at) >= date('now', '-6 days')`
      ),
      query<TrafficRow>(
        `SELECT COUNT(*) AS views,
                COUNT(DISTINCT CASE WHEN visitor_id <> '' THEN visitor_id END) AS visitors
           FROM page_views
          WHERE date(created_at) >= date('now', '-29 days')`
      ),
      query<DailyRow>(
        `SELECT date(created_at) AS day,
                COUNT(*) AS views,
                COUNT(DISTINCT CASE WHEN visitor_id <> '' THEN visitor_id END) AS visitors
           FROM page_views
          WHERE date(created_at) >= date('now', '-29 days')
          GROUP BY day
          ORDER BY day`
      ),
      query<{ path: string; views: number }>(
        `SELECT path, COUNT(*) AS views
           FROM page_views
          GROUP BY path
          ORDER BY views DESC, path ASC
          LIMIT 8`
      ),
    ]);

    return {
      totalViews: Number(overall[0]?.views ?? 0),
      uniqueVisitors: Number(overall[0]?.visitors ?? 0),
      viewsToday: Number(today[0]?.views ?? 0),
      visitorsToday: Number(today[0]?.visitors ?? 0),
      views7: Number(week[0]?.views ?? 0),
      visitors7: Number(week[0]?.visitors ?? 0),
      views30: Number(month[0]?.views ?? 0),
      visitors30: Number(month[0]?.visitors ?? 0),
      daily: buildDailySeries(dailyRows),
      topPages: topPages.map((row) => ({
        path: String(row.path),
        views: Number(row.views ?? 0),
      })),
    };
  } catch (err) {
    console.error(
      "[analytics] traffic stats failed:",
      err instanceof Error ? err.message : err
    );
    return EMPTY_TRAFFIC;
  }
}

export interface RecentComment {
  id: number;
  subject: string;
  name: string;
  message: string;
  created_at: string;
}

export interface RecentShare {
  id: number;
  platform: string;
  subject: string;
  kind: string;
  message: string;
  created_at: string;
}

export interface ShareSummary {
  total: number;
  whatsapp: number;
  telegram: number;
  copy: number;
  today: number;
}

const EMPTY_SHARE_SUMMARY: ShareSummary = {
  total: 0,
  whatsapp: 0,
  telegram: 0,
  copy: 0,
  today: 0,
};

/** Most recent comments across every subject. */
export async function getRecentComments(limit = 40): Promise<RecentComment[]> {
  try {
    const rows = await query<{
      id: number;
      subject: string;
      name: string;
      message: string;
      created_at: string;
    }>(
      `SELECT id, subject, name, message, created_at
         FROM comments
        ORDER BY created_at DESC, id DESC
        LIMIT ?`,
      [limit]
    );
    return rows.map((row) => ({
      id: Number(row.id),
      subject: String(row.subject ?? ""),
      name: String(row.name ?? "Guest"),
      message: String(row.message ?? ""),
      created_at: String(row.created_at ?? ""),
    }));
  } catch (err) {
    console.error(
      "[analytics] recent comments failed:",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}

/** Most recent share clicks across every subject and platform. */
export async function getRecentShares(limit = 40): Promise<RecentShare[]> {
  try {
    await ensureAnalyticsTables();
    const rows = await query<{
      id: number;
      platform: string;
      subject: string;
      kind: string;
      message: string;
      created_at: string;
    }>(
      `SELECT id, platform, subject, kind, message, created_at
         FROM shares
        ORDER BY created_at DESC, id DESC
        LIMIT ?`,
      [limit]
    );
    return rows.map((row) => ({
      id: Number(row.id),
      platform: String(row.platform ?? "whatsapp"),
      subject: String(row.subject ?? ""),
      kind: String(row.kind ?? "subject"),
      message: String(row.message ?? ""),
      created_at: String(row.created_at ?? ""),
    }));
  } catch (err) {
    console.error(
      "[analytics] recent shares failed:",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}

/** Share totals by platform, plus today's count. */
export async function getShareSummary(): Promise<ShareSummary> {
  try {
    await ensureAnalyticsTables();
    const [overall, today] = await Promise.all([
      query<{
        total: number;
        whatsapp: number;
        telegram: number;
        copy: number;
      }>(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN platform = 'whatsapp' THEN 1 ELSE 0 END) AS whatsapp,
                SUM(CASE WHEN platform = 'telegram' THEN 1 ELSE 0 END) AS telegram,
                SUM(CASE WHEN platform = 'copy' THEN 1 ELSE 0 END) AS copy
           FROM shares`
      ),
      query<{ today: number }>(
        `SELECT COUNT(*) AS today
           FROM shares
          WHERE date(created_at) = date('now')`
      ),
    ]);

    const row = overall[0];
    return {
      total: Number(row?.total ?? 0),
      whatsapp: Number(row?.whatsapp ?? 0),
      telegram: Number(row?.telegram ?? 0),
      copy: Number(row?.copy ?? 0),
      today: Number(today[0]?.today ?? 0),
    };
  } catch (err) {
    console.error(
      "[analytics] share summary failed:",
      err instanceof Error ? err.message : err
    );
    return EMPTY_SHARE_SUMMARY;
  }
}

export interface AdminInsights {
  traffic: TrafficStats;
  comments: RecentComment[];
  shares: RecentShare[];
  shareSummary: ShareSummary;
}

/** Everything the admin dashboard needs from the analytics tables. */
export async function getAdminInsights(): Promise<AdminInsights> {
  const [traffic, comments, shares, shareSummary] = await Promise.all([
    getTrafficStats(),
    getRecentComments(40),
    getRecentShares(40),
    getShareSummary(),
  ]);
  return { traffic, comments, shares, shareSummary };
}
