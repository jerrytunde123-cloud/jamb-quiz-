import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getPastWeekWinners, getWeeklyRanking } from "@/lib/weekly";
import { WeeklyBoard } from "@/components/WeeklyRanking";
import type { PastWeekWinner } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Weekly Mock Ranking · JAMB Practice",
  description:
    "This week's JAMB mock exam rankings. The top 3 scorers earn points and appear on everyone's dashboard.",
};

export default async function WeeklyPage() {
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
    <>
      <header className="topbar">
        <div className="brand">
          <Image
            src="/logo.png"
            alt="Success Academy Logo"
            width={42}
            height={42}
            className="logo-img"
            priority
          />
          <div>
            <h1>SUCCESS ACADEMY</h1>
            <span>UTME LAB · JAMB/WAEC Practice</span>
          </div>
        </div>
        <nav className="socials">
          <Link className="contact-link" href="/">
            <i className="fas fa-arrow-left" /> Home
          </Link>
          <Link className="contact-link" href="/mock">
            <i className="fas fa-clipboard-check" /> Mock Exam
          </Link>
        </nav>
      </header>

      <main className="container">
        <div className="weekly-page-head">
          <div>
            <div className="assist-eyebrow">
              <i className="fas fa-trophy" /> WEEKLY RANKING
            </div>
            <h2 className="section-title">Weekly JAMB Mock Ranking</h2>
            <p className="muted">
              Ranked by your best 4-subject mock of the week (out of 60).
              Fastest time breaks ties. Top 3 earn 30 / 20 / 10 points and appear
              on everyone&apos;s dashboard.
            </p>
          </div>
          <Link href="/mock" className="btn-primary weekly-cta">
            <i className="fas fa-play" /> Take the Mock
          </Link>
        </div>

        <WeeklyBoard initial={ranking} />

        {byWeek.size > 0 && (
          <section className="weekly-past">
            <h3 className="section-title">Previous Weeks&apos; Top 3</h3>
            <div className="weekly-past-list">
              {[...byWeek.entries()].map(([weekKey, winners]) => (
                <div className="weekly-past-card" key={weekKey}>
                  <h4>{winners[0]?.week_label ?? weekKey}</h4>
                  {winners.map((winner) => (
                    <div className="weekly-past-row" key={`${weekKey}-${winner.rank}`}>
                      <span className="weekly-rank">
                        {winner.rank === 1
                          ? "🥇"
                          : winner.rank === 2
                          ? "🥈"
                          : "🥉"}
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
      </main>
    </>
  );
}
