import type { Metadata } from "next";
import Link from "next/link";
import { getPastWeekWinners, getWeeklyRanking } from "@/lib/weekly";
import { WeeklyBoard } from "@/components/WeeklyRanking";
import { ArenaShell } from "@/components/ArenaShell";
import { processPendingWeeklyRewards } from "@/lib/monetization";
import type { PastWeekWinner } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Weekly Mock Ranking · JAMB Practice",
  description:
    "This week's JAMB mock exam rankings. The top 3 scorers earn points, wallet rewards and appear on everyone's dashboard.",
};

export default async function WeeklyPage() {
  // Pay out any completed week's top-3 wallet rewards (idempotent).
  try {
    await processPendingWeeklyRewards();
  } catch (err) {
    console.warn(
      "[rewards] weekly page payout failed:",
      err instanceof Error ? err.message : err
    );
  }

  const [ranking, pastWinners] = await Promise.all([
    getWeeklyRanking({ limit: 100 }),
    getPastWeekWinners(12),
  ]);

  const byWeek = new Map<string, PastWeekWinner[]>();
  for (const winner of pastWinners) {
    const list = byWeek.get(winner.week_key) ?? [];
    list.push(winner);
    byWeek.set(winner.week_key, list);
  }

  return (
    <ArenaShell>
      <div className="weekly-page-head">
        <div>
          <span className="arena-eyebrow">
            <i className="fas fa-ranking-star" /> Weekly Ranking
          </span>
          <h1>Weekly Leaderboard</h1>
          <p>
            Ranked by your best 4-subject mock of the week (out of 60). Fastest
            time breaks ties. Top 3 earn 30 / 20 / 10 points, ₦300 / ₦200 / ₦100
            wallet rewards and appear on everyone&apos;s dashboard.
          </p>
        </div>
        <div className="weekly-page-actions">
          <Link href="/mock" className="btn-primary weekly-cta">
            <i className="fas fa-play" /> Take the Mock
          </Link>
          <Link href="/weekly/subjects" className="btn-secondary weekly-cta">
            <i className="fas fa-book-open-reader" /> All-Subject Ranking
          </Link>
        </div>
      </div>

      <WeeklyBoard initial={ranking} />

      {byWeek.size > 0 && (
        <section className="weekly-past">
          <div className="arena-card-head">
            <span className="arena-section-label">Hall of Fame</span>
          </div>
          <h3 className="section-title">Previous Weeks&apos; Top 3</h3>
          <div className="weekly-past-list">
            {[...byWeek.entries()].map(([weekKey, winners]) => (
              <div className="weekly-past-card" key={weekKey}>
                <h4>{winners[0]?.week_label ?? weekKey}</h4>
                {winners.map((winner) => (
                  <div
                    className="weekly-past-row"
                    key={`${weekKey}-${winner.rank}`}
                  >
                    <span className="weekly-rank">
                      {winner.rank === 1
                        ? "🥇"
                        : winner.rank === 2
                        ? "🥈"
                        : "🥉"}
                    </span>
                    <span className="weekly-past-avatar" aria-hidden="true">
                      {winner.nickname.trim().charAt(0).toUpperCase() || "?"}
                    </span>
                    <span className="weekly-past-name">{winner.nickname}</span>
                    <span className="lb-score">
                      {winner.score}/{winner.total}
                    </span>
                    <span className="weekly-points-badge">
                      +{winner.points} pts
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      )}
    </ArenaShell>
  );
}
