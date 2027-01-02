import type { Metadata } from "next";
import Link from "next/link";
import { getSubjectWeeklyRanking } from "@/lib/subject-weekly";
import { processPendingSubjectWeeklyRewards } from "@/lib/monetization";
import { SubjectWeeklyBoard } from "@/components/SubjectWeeklyRanking";
import { ArenaShell } from "@/components/ArenaShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "All-Subject Weekly Ranking · JAMB Practice",
  description:
    "This week's all-subject quiz rankings. Any subject quiz counts — the top 5 earn wallet rewards.",
};

export default async function SubjectWeeklyPage() {
  // Pay out any completed week's top-five subject rewards (idempotent).
  try {
    await processPendingSubjectWeeklyRewards();
  } catch (err) {
    console.warn(
      "[rewards] subject weekly page payout failed:",
      err instanceof Error ? err.message : err
    );
  }

  const ranking = await getSubjectWeeklyRanking({ limit: 100 });

  return (
    <ArenaShell>
      <div className="weekly-page-head">
        <div>
          <span className="arena-eyebrow">
            <i className="fas fa-book-open-reader" /> All-Subject Weekly Ranking
          </span>
          <h1>All-Subject Weekly Leaderboard</h1>
          <p>
            Ranked by your best subject quiz percentage of the week — any
            subject counts. Fastest time breaks ties. Top 5 earn ₦100 each
            (1st–3rd) and ₦50 each (4th–5th) in wallet rewards, paid when the
            week ends. The 4-subject mock ranking remains separate.
          </p>
        </div>
        <div className="weekly-page-actions">
          <Link href="/" className="btn-primary weekly-cta">
            <i className="fas fa-play" /> Take a Subject Quiz
          </Link>
          <Link href="/weekly" className="btn-secondary weekly-cta">
            <i className="fas fa-trophy" /> Mock Ranking
          </Link>
        </div>
      </div>

      <SubjectWeeklyBoard initial={ranking} />
    </ArenaShell>
  );
}
