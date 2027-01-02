/**
 * Admin business overview.
 *
 * Revenue, wallets, passes, free trials, mock activity and weekly payouts are
 * read from the monetization/weekly tables. Every query is defensive so a
 * partially migrated database still renders the rest of the dashboard.
 */
import { ensureMonetizationTables } from "./monetization";
import { ensureMockTables } from "./weekly";
import { ensureSubjectWeeklyTables } from "./subject-weekly";
import { query, queryOne } from "./turso";

export interface AdminPaymentRow {
  reference: string;
  userId: string;
  nickname: string;
  purpose: string;
  amountKobo: number;
  status: string;
  provider: string;
  paidAt: string;
  createdAt: string;
}

export interface AdminLearnerRow {
  userId: string;
  nickname: string;
  balanceKobo: number;
  activePass: string;
  joinedAt: string;
}

export interface AdminPayoutRow {
  weekKey: string;
  rank: number;
  nickname: string;
  amountKobo: number;
  createdAt: string;
}

export interface AdminBusinessStats {
  users: {
    total: number;
    today: number;
    week: number;
    month: number;
  };
  wallets: {
    totalBalanceKobo: number;
    fundedWallets: number;
  };
  payments: {
    totalCount: number;
    successCount: number;
    pendingCount: number;
    failedCount: number;
    successRate: number;
    collectedTotalKobo: number;
    collectedTodayKobo: number;
    collected7Kobo: number;
    collected30Kobo: number;
    paystackCollectedKobo: number;
    testCollectedKobo: number;
    paystackSuccessCount: number;
    testSuccessCount: number;
  };
  purposes: Array<{ purpose: string; count: number; amountKobo: number }>;
  passes: {
    activeTotal: number;
    activeUsers: number;
    activeDay: number;
    activeWeek: number;
    activeMonth: number;
  };
  trials: {
    today: number;
    total: number;
  };
  mock: {
    total: number;
    today: number;
    week: number;
  };
  rewards: {
    totalPaidKobo: number;
    payoutCount: number;
    recent: AdminPayoutRow[];
  };
  recentPayments: AdminPaymentRow[];
  recentLearners: AdminLearnerRow[];
}

const EMPTY_STATS: AdminBusinessStats = {
  users: { total: 0, today: 0, week: 0, month: 0 },
  wallets: { totalBalanceKobo: 0, fundedWallets: 0 },
  payments: {
    totalCount: 0,
    successCount: 0,
    pendingCount: 0,
    failedCount: 0,
    successRate: 0,
    collectedTotalKobo: 0,
    collectedTodayKobo: 0,
    collected7Kobo: 0,
    collected30Kobo: 0,
    paystackCollectedKobo: 0,
    testCollectedKobo: 0,
    paystackSuccessCount: 0,
    testSuccessCount: 0,
  },
  purposes: [],
  passes: {
    activeTotal: 0,
    activeUsers: 0,
    activeDay: 0,
    activeWeek: 0,
    activeMonth: 0,
  },
  trials: { today: 0, total: 0 },
  mock: { total: 0, today: 0, week: 0 },
  rewards: { totalPaidKobo: 0, payoutCount: 0, recent: [] },
  recentPayments: [],
  recentLearners: [],
};

function n(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Business, learner and payment overview for the admin command center. */
export async function getAdminBusinessStats(): Promise<AdminBusinessStats> {
  try {
    await Promise.all([
      ensureMonetizationTables(),
      ensureMockTables().catch(() => {}),
      ensureSubjectWeeklyTables().catch(() => {}),
    ]);

    const nowMs = Date.now();
    const [
      userTotals,
      walletTotals,
      paymentTotals,
      providerTotals,
      purposeRows,
      passTotals,
      trialToday,
      trialTotals,
      mockTotals,
      rewardTotals,
      recentPayouts,
      subjectRewardTotals,
      recentSubjectPayouts,
      recentPayments,
      recentLearners,
    ] = await Promise.all([
      queryOne<{
        total: number;
        today: number;
        week: number;
        month: number;
      }>(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END) AS today,
                SUM(CASE WHEN date(created_at) >= date('now', '-6 days') THEN 1 ELSE 0 END) AS week,
                SUM(CASE WHEN date(created_at) >= date('now', '-29 days') THEN 1 ELSE 0 END) AS month
           FROM users`
      ),
      queryOne<{ total_balance: number; funded: number }>(
        `SELECT COALESCE(SUM(balance_kobo), 0) AS total_balance,
                SUM(CASE WHEN balance_kobo > 0 THEN 1 ELSE 0 END) AS funded
           FROM wallets`
      ),
      queryOne<{
        total_count: number;
        success_count: number;
        pending_count: number;
        failed_count: number;
        collected_total: number;
        collected_today: number;
        collected_week: number;
        collected_month: number;
      }>(
        `SELECT COUNT(*) AS total_count,
                SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) AS success_count,
                SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
                SUM(CASE WHEN status NOT IN ('success', 'pending') THEN 1 ELSE 0 END) AS failed_count,
                COALESCE(SUM(CASE WHEN status = 'success' THEN amount_kobo ELSE 0 END), 0) AS collected_total,
                COALESCE(SUM(CASE WHEN status = 'success'
                                   AND date(COALESCE(paid_at, created_at)) = date('now')
                                  THEN amount_kobo ELSE 0 END), 0) AS collected_today,
                COALESCE(SUM(CASE WHEN status = 'success'
                                   AND date(COALESCE(paid_at, created_at)) >= date('now', '-6 days')
                                  THEN amount_kobo ELSE 0 END), 0) AS collected_week,
                COALESCE(SUM(CASE WHEN status = 'success'
                                   AND date(COALESCE(paid_at, created_at)) >= date('now', '-29 days')
                                  THEN amount_kobo ELSE 0 END), 0) AS collected_month
           FROM payments`
      ),
      query<{ provider: string; count: number; amount: number }>(
        `SELECT provider, COUNT(*) AS count, COALESCE(SUM(amount_kobo), 0) AS amount
           FROM payments
          WHERE status = 'success'
          GROUP BY provider`
      ),
      query<{ purpose: string; count: number; amount: number }>(
        `SELECT purpose, COUNT(*) AS count, COALESCE(SUM(amount_kobo), 0) AS amount
           FROM payments
          WHERE status = 'success'
          GROUP BY purpose
          ORDER BY amount DESC`
      ),
      queryOne<{
        active_users: number;
        day_count: number;
        week_count: number;
        month_count: number;
      }>(
        `SELECT COUNT(DISTINCT user_id) AS active_users,
                SUM(CASE WHEN kind = 'day' THEN 1 ELSE 0 END) AS day_count,
                SUM(CASE WHEN kind = 'week' THEN 1 ELSE 0 END) AS week_count,
                SUM(CASE WHEN kind = 'month' THEN 1 ELSE 0 END) AS month_count
           FROM passes
          WHERE expires_at > ?`,
        [nowMs]
      ),
      queryOne<{ c: number }>(
        `SELECT COUNT(*) AS c FROM daily_usage WHERE date(created_at) = date('now')`
      ),
      queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM daily_usage`),
      queryOne<{ total: number; today: number; week: number }>(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END) AS today,
                SUM(CASE WHEN date(created_at) >= date('now', '-6 days') THEN 1 ELSE 0 END) AS week
           FROM mock_attempts`
      ),
      queryOne<{ total: number; c: number }>(
        `SELECT COALESCE(SUM(amount_kobo), 0) AS total, COUNT(*) AS c
           FROM weekly_reward_payouts`
      ),
      query<{
        week_key: string;
        rank: number;
        nickname: string;
        amount_kobo: number;
        created_at: string;
      }>(
        `SELECT week_key, rank, nickname, amount_kobo, created_at
           FROM weekly_reward_payouts
          ORDER BY created_at DESC, week_key DESC, rank ASC
          LIMIT 6`
      ),
      queryOne<{ total: number; c: number }>(
        `SELECT COALESCE(SUM(amount_kobo), 0) AS total, COUNT(*) AS c
           FROM subject_weekly_reward_payouts`
      ),
      query<{
        week_key: string;
        rank: number;
        nickname: string;
        amount_kobo: number;
        created_at: string;
      }>(
        `SELECT week_key, rank, nickname, amount_kobo, created_at
           FROM subject_weekly_reward_payouts
          ORDER BY created_at DESC, week_key DESC, rank ASC
          LIMIT 6`
      ),
      query<{
        reference: string;
        user_id: string;
        nickname: string | null;
        purpose: string;
        amount_kobo: number;
        status: string;
        provider: string;
        paid_at: string | null;
        created_at: string;
      }>(
        `SELECT p.reference, p.user_id,
                COALESCE(NULLIF(u.nickname, ''), 'Guest') AS nickname,
                p.purpose, p.amount_kobo, p.status, p.provider, p.paid_at, p.created_at
           FROM payments p
           LEFT JOIN users u ON u.id = p.user_id
          ORDER BY p.created_at DESC, p.reference DESC
          LIMIT 12`
      ),
      query<{
        id: string;
        nickname: string | null;
        balance_kobo: number | null;
        created_at: string;
        active_pass: string | null;
      }>(
        `SELECT u.id,
                COALESCE(NULLIF(u.nickname, ''), 'Guest') AS nickname,
                COALESCE(w.balance_kobo, 0) AS balance_kobo,
                u.created_at,
                (SELECT p.kind FROM passes p
                  WHERE p.user_id = u.id AND p.expires_at > ?
                  ORDER BY p.expires_at DESC LIMIT 1) AS active_pass
           FROM users u
           LEFT JOIN wallets w ON w.user_id = u.id
          ORDER BY u.created_at DESC, u.id DESC
          LIMIT 8`,
        [nowMs]
      ),
    ]);

    const totalPayments = n(paymentTotals?.total_count);
    const successPayments = n(paymentTotals?.success_count);
    const recentRewardPayouts = [...recentPayouts, ...recentSubjectPayouts]
      .sort((a, b) =>
        String(b.created_at || "").localeCompare(String(a.created_at || ""))
      )
      .slice(0, 6);
    let paystackCollectedKobo = 0;
    let testCollectedKobo = 0;
    let paystackSuccessCount = 0;
    let testSuccessCount = 0;
    for (const row of providerTotals) {
      if (row.provider === "test") {
        testCollectedKobo += n(row.amount);
        testSuccessCount += n(row.count);
      } else {
        paystackCollectedKobo += n(row.amount);
        paystackSuccessCount += n(row.count);
      }
    }

    return {
      users: {
        total: n(userTotals?.total),
        today: n(userTotals?.today),
        week: n(userTotals?.week),
        month: n(userTotals?.month),
      },
      wallets: {
        totalBalanceKobo: n(walletTotals?.total_balance),
        fundedWallets: n(walletTotals?.funded),
      },
      payments: {
        totalCount: totalPayments,
        successCount: successPayments,
        pendingCount: n(paymentTotals?.pending_count),
        failedCount: n(paymentTotals?.failed_count),
        successRate:
          totalPayments > 0
            ? Math.round((successPayments / totalPayments) * 100)
            : 0,
        collectedTotalKobo: n(paymentTotals?.collected_total),
        collectedTodayKobo: n(paymentTotals?.collected_today),
        collected7Kobo: n(paymentTotals?.collected_week),
        collected30Kobo: n(paymentTotals?.collected_month),
        paystackCollectedKobo,
        testCollectedKobo,
        paystackSuccessCount,
        testSuccessCount,
      },
      purposes: purposeRows.map((row) => ({
        purpose: String(row.purpose || "unknown"),
        count: n(row.count),
        amountKobo: n(row.amount),
      })),
      passes: {
        activeUsers: n(passTotals?.active_users),
        activeDay: n(passTotals?.day_count),
        activeWeek: n(passTotals?.week_count),
        activeMonth: n(passTotals?.month_count),
        activeTotal:
          n(passTotals?.day_count) +
          n(passTotals?.week_count) +
          n(passTotals?.month_count),
      },
      trials: {
        today: n(trialToday?.c),
        total: n(trialTotals?.c),
      },
      mock: {
        total: n(mockTotals?.total),
        today: n(mockTotals?.today),
        week: n(mockTotals?.week),
      },
      rewards: {
        totalPaidKobo:
          n(rewardTotals?.total) + n(subjectRewardTotals?.total),
        payoutCount: n(rewardTotals?.c) + n(subjectRewardTotals?.c),
        recent: recentRewardPayouts.map((row) => ({
          weekKey: String(row.week_key || ""),
          rank: n(row.rank),
          nickname: String(row.nickname || "Guest"),
          amountKobo: n(row.amount_kobo),
          createdAt: String(row.created_at || ""),
        })),
      },
      recentPayments: recentPayments.map((row) => ({
        reference: String(row.reference || ""),
        userId: String(row.user_id || ""),
        nickname: String(row.nickname || "Guest"),
        purpose: String(row.purpose || ""),
        amountKobo: n(row.amount_kobo),
        status: String(row.status || "pending"),
        provider: String(row.provider || "paystack"),
        paidAt: String(row.paid_at || ""),
        createdAt: String(row.created_at || ""),
      })),
      recentLearners: recentLearners.map((row) => ({
        userId: String(row.id || ""),
        nickname: String(row.nickname || "Guest"),
        balanceKobo: n(row.balance_kobo),
        activePass: String(row.active_pass || ""),
        joinedAt: String(row.created_at || ""),
      })),
    };
  } catch (err) {
    console.error(
      "[admin] getAdminBusinessStats error:",
      err instanceof Error ? err.message : err
    );
    return EMPTY_STATS;
  }
}
