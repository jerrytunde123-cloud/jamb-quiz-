import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAdminStats, getSubjects, revalidateQuestionBank } from "@/lib/quiz";
import { getAdminInsights } from "@/lib/analytics";
import { getAdminBusinessStats } from "@/lib/admin";
import { getWeeklyTopThree } from "@/lib/weekly";
import {
  isPaystackConfigured,
  isPaystackTestMode,
  processPendingWeeklyRewards,
} from "@/lib/monetization";
import { formatNaira } from "@/lib/monetization-shared";
import { getSubjectIcon } from "@/lib/subjects";
import { isValidAdminKey } from "@/lib/auth";
import { AdminShareLinks } from "@/components/AdminShareLinks";
import { AdminInsights } from "@/components/AdminInsights";
import { AdminBusiness } from "@/components/AdminBusiness";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Command Center · Success Academy UTME LAB",
};

interface Props {
  searchParams: Promise<{
    error?: string;
    synced?: string;
    rewards?: string;
    reconciled?: string;
    reason?: string;
  }>;
}

/** Action to authenticate admin using the secret key from .env */
async function unlockAdmin(formData: FormData) {
  "use server";
  const key = String(formData.get("adminKey") || "").trim();

  if (isValidAdminKey(key)) {
    const cookieStore = await cookies();
    cookieStore.set("admin_session", key, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });
    redirect("/admin");
  } else {
    redirect("/admin?error=invalid");
  }
}

/** Action to lock the panel */
async function lockAdmin() {
  "use server";
  const cookieStore = await cookies();
  cookieStore.delete("admin_session");
  redirect("/admin");
}

/** Action to revalidate question bank freshness and sync caches */
async function syncBank() {
  "use server";
  const cookieStore = await cookies();
  const sessionKey = cookieStore.get("admin_session")?.value;
  if (!isValidAdminKey(sessionKey)) redirect("/admin?error=invalid");
  await revalidateQuestionBank();
  redirect("/admin?synced=true");
}

/** Action to settle any completed-week weekly rewards that are still pending */
async function runWeeklyRewards() {
  "use server";
  const cookieStore = await cookies();
  const sessionKey = cookieStore.get("admin_session")?.value;
  if (!isValidAdminKey(sessionKey)) redirect("/admin?error=invalid");

  let paid = 0;
  try {
    paid = (await processPendingWeeklyRewards()).paid;
  } catch (err) {
    console.error(
      "[admin] weekly rewards run failed:",
      err instanceof Error ? err.message : err
    );
    redirect("/admin?rewards=error");
  }
  redirect(`/admin?rewards=${paid}`);
}

function AdminBackdrop() {
  return (
    <div className="admin-aurora" aria-hidden="true">
      <span className="admin-orb admin-orb-1" />
      <span className="admin-orb admin-orb-2" />
      <span className="admin-orb admin-orb-3" />
    </div>
  );
}

function KpiCard({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  icon: string;
  tone: "gold" | "violet" | "lime" | "cyan" | "pink" | "plain";
}) {
  return (
    <div className={`admin-kpi tone-${tone}`}>
      <div className="admin-kpi-top">
        <span>{label}</span>
        <span className="admin-kpi-icon">
          <i className={`fas ${icon}`} />
        </span>
      </div>
      <strong>{value}</strong>
      <small>{hint}</small>
    </div>
  );
}

function SectionHead({
  eyebrow,
  title,
  description,
  icon,
}: {
  eyebrow: string;
  title: string;
  description: string;
  icon: string;
}) {
  return (
    <div className="admin-section-head">
      <div>
        <span className="admin-eyebrow">
          <i className={`fas ${icon}`} /> {eyebrow}
        </span>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}

export default async function AdminPage({ searchParams }: Props) {
  const { error, synced, rewards, reconciled, reason } = await searchParams;
  const cookieStore = await cookies();
  const sessionKey = cookieStore.get("admin_session")?.value;
  const isAuthed = isValidAdminKey(sessionKey);

  if (!isAuthed) {
    return (
      <main className="admin-shell admin-auth-shell">
        <AdminBackdrop />
        <div className="admin-auth-card">
          <div className="admin-auth-top">
            <Image
              src="/logo.png"
              alt="Success Academy Logo"
              width={58}
              height={58}
              className="admin-auth-logo"
              priority
            />
            <span className="admin-eyebrow">
              <i className="fas fa-shield-halved" /> Restricted area
            </span>
            <h1>Admin Command Center</h1>
            <p>
              Enter your secret admin key to manage revenue, learners,
              analytics, sharing and question-bank operations.
            </p>
          </div>

          <form action={unlockAdmin} className="admin-auth-form">
            <label htmlFor="adminKey">Admin secret key</label>
            <div className="admin-input-wrap">
              <i className="fas fa-key" />
              <input
                id="adminKey"
                type="password"
                name="adminKey"
                placeholder="Enter admin secret key"
                required
                autoFocus
                autoComplete="off"
              />
            </div>
            {error === "invalid" && (
              <p className="admin-alert danger" role="alert">
                <i className="fas fa-circle-exclamation" /> Incorrect admin key.
                Please try again.
              </p>
            )}
            <button className="admin-btn primary block" type="submit">
              <i className="fas fa-unlock" /> Unlock dashboard
            </button>
          </form>

          <div className="admin-auth-foot">
            <Link href="/">
              <i className="fas fa-arrow-left" /> Back to public site
            </Link>
            <span>Success Academy · UTME LAB</span>
          </div>
        </div>
      </main>
    );
  }

  const [subjects, stats, insights, business, weeklyTop] = await Promise.all([
    getSubjects(),
    getAdminStats(),
    getAdminInsights(),
    getAdminBusinessStats(),
    getWeeklyTopThree(),
  ]);

  const paystackConfigured = isPaystackConfigured();
  const testCheckout = isPaystackTestMode();
  const paymentStatusLabel = paystackConfigured
    ? "Paystack connected"
    : testCheckout
      ? "Test checkout active"
      : "Paystack not configured";
  const totalPractice =
    (stats?.totalAttempts ?? 0) + business.mock.total;
  const subjectAttemptMap = new Map<string, { count: number; avg_score: number }>();
  for (const row of stats?.subjectAttempts ?? []) {
    subjectAttemptMap.set(row.subject.toLowerCase(), row);
  }

  const rewardsPaid =
    rewards !== undefined && rewards !== "error" ? Number(rewards) : null;
  const reconcileReason = (reason || "not confirmed").replace(/_/g, " ");

  return (
    <div className="admin-shell">
      <AdminBackdrop />

      <header className="admin-topbar">
        <Link href="/admin" className="admin-brand">
          <Image
            src="/logo.png"
            alt="Success Academy Logo"
            width={42}
            height={42}
            className="admin-brand-logo"
            priority
          />
          <span className="admin-brand-copy">
            <small>Success Academy · UTME LAB</small>
            <strong>Admin Command Center</strong>
          </span>
        </Link>

        <div className="admin-topbar-actions">
          <span
            className={`admin-chip status-chip ${
              paystackConfigured ? "is-live" : testCheckout ? "is-warn" : "is-danger"
            }`}
            title="Paystack configuration status on this server"
          >
            <i className="fas fa-circle" /> {paymentStatusLabel}
          </span>
          <Link href="/" className="admin-btn ghost">
            <i className="fas fa-arrow-up-right-from-square" /> View site
          </Link>
          <form action={lockAdmin}>
            <button
              type="submit"
              className="admin-btn danger"
              title="Lock panel and sign out"
            >
              <i className="fas fa-lock" /> Lock
            </button>
          </form>
        </div>
      </header>

      <main className="admin-main">
        <section className="admin-hero" id="overview">
          <div className="admin-hero-copy">
            <span className="admin-eyebrow">
              <i className="fas fa-bolt" /> Live operations
            </span>
            <h1>
              Welcome back to the <span>command center</span>
            </h1>
            <p>
              Revenue, learners, access passes, traffic and sharing — every
              signal from UTME LAB in one focused workspace.
            </p>
            <div className="admin-hero-meta">
              <span>
                <i className="fas fa-calendar-week" /> {weeklyTop.weekLabel}
              </span>
              <span>
                <i className="fas fa-earth-africa" /> {weeklyTop.totalPlayers}{" "}
                mock player{weeklyTop.totalPlayers === 1 ? "" : "s"} this week
              </span>
            </div>
          </div>

          <div className="admin-hero-actions">
            <form action={syncBank}>
              <button
                type="submit"
                className="admin-btn primary"
                title="Query UTME Lab API with ETags, refresh catalog and prune stale pools"
              >
                <i className="fas fa-arrows-rotate" /> Sync Question Bank
              </button>
            </form>
            <form action={runWeeklyRewards}>
              <button
                type="submit"
                className="admin-btn"
                title="Settle any pending rewards for completed mock weeks"
              >
                <i className="fas fa-gift" /> Run weekly rewards
              </button>
            </form>
            <Link href="/admin" className="admin-btn ghost">
              <i className="fas fa-rotate-right" /> Refresh
            </Link>
          </div>
        </section>

        {synced === "true" && (
          <div className="admin-alert success" role="status">
            <i className="fas fa-circle-check" />
            <span>
              Question bank revalidated with UTME Lab. All caches and subject
              pools are up to date.
            </span>
          </div>
        )}
        {rewards === "error" && (
          <div className="admin-alert danger" role="alert">
            <i className="fas fa-circle-exclamation" />
            <span>
              Could not run weekly rewards right now. Check the server logs and
              try again.
            </span>
          </div>
        )}
        {rewardsPaid !== null && (
          <div className="admin-alert success" role="status">
            <i className="fas fa-gift" />
            <span>
              {rewardsPaid === 0
                ? "Weekly rewards are up to date — no completed-week payouts were pending."
                : `Paid ${rewardsPaid} weekly wallet reward${
                    rewardsPaid === 1 ? "" : "s"
                  } to completed-week winners.`}
            </span>
          </div>
        )}
        {reconciled === "settled" && (
          <div className="admin-alert success" role="status">
            <i className="fas fa-circle-check" />
            <span>
              Payment verified with Paystack. The wallet top-up or plan pass was
              applied to the learner.
            </span>
          </div>
        )}
        {reconciled === "already" && (
          <div className="admin-alert success" role="status">
            <i className="fas fa-circle-check" />
            <span>
              Payment was already settled — no duplicate credit was applied.
            </span>
          </div>
        )}
        {reconciled === "failed" && (
          <div className="admin-alert danger" role="alert">
            <i className="fas fa-circle-exclamation" />
            <span>
              Paystack has not confirmed this payment yet ({reconcileReason}).
              The learner’s wallet/pass was not changed.
            </span>
          </div>
        )}
        {reconciled === "error" && (
          <div className="admin-alert danger" role="alert">
            <i className="fas fa-circle-exclamation" />
            <span>
              Could not verify this payment with Paystack. Check the server logs
              and Paystack configuration, then try again.
            </span>
          </div>
        )}

        <nav className="admin-subnav" aria-label="Admin dashboard sections">
          <a href="#overview" className="is-active">
            Overview
          </a>
          <a href="#revenue">Revenue</a>
          <a href="#learners">Learners</a>
          <a href="#traffic">Traffic</a>
          <a href="#shares">Shares</a>
          <a href="#comments">Comments</a>
          <a href="#subjects">Subjects</a>
          <a href="#share-center">Share Studio</a>
        </nav>

        <div className="admin-kpi-grid">
          <KpiCard
            label="Paystack collected"
            value={formatNaira(business.payments.paystackCollectedKobo)}
            hint={`${business.payments.successRate}% payment success · all time`}
            icon="fa-sack-dollar"
            tone="gold"
          />
          <KpiCard
            label="Learners"
            value={business.users.total.toLocaleString("en-NG")}
            hint={`+${business.users.today} today · +${business.users.week} this week`}
            icon="fa-users"
            tone="violet"
          />
          <KpiCard
            label="Active passes"
            value={business.passes.activeTotal.toLocaleString("en-NG")}
            hint={`${business.passes.activeUsers} learners with unlimited access`}
            icon="fa-crown"
            tone="lime"
          />
          <KpiCard
            label="Wallet balances"
            value={formatNaira(business.wallets.totalBalanceKobo)}
            hint={`${business.wallets.fundedWallets} funded wallets`}
            icon="fa-wallet"
            tone="cyan"
          />
          <KpiCard
            label="Practice activity"
            value={totalPractice.toLocaleString("en-NG")}
            hint={`${stats?.totalAttempts ?? 0} quizzes · ${business.mock.total} mocks`}
            icon="fa-graduation-cap"
            tone="pink"
          />
          <KpiCard
            label="Views today"
            value={insights.traffic.viewsToday.toLocaleString("en-NG")}
            hint={`${insights.traffic.visitorsToday} unique visitors today`}
            icon="fa-chart-line"
            tone="violet"
          />
        </div>

        <AdminBusiness business={business} weekly={weeklyTop} />

        <AdminInsights insights={insights} subjects={subjects} />

        <section id="subjects" className="admin-section">
          <SectionHead
            eyebrow="Content"
            title="Subject Performance & Catalog"
            description="Question-bank health, attempt volume and average scores across every live subject."
            icon="fa-book-open"
          />

          <div className="admin-grid-2">
            <div className="admin-card admin-table-card">
              <div className="admin-card-head">
                <div>
                  <h3>
                    <i className="fas fa-ranking-star" /> Most practiced subjects
                  </h3>
                  <p>Ranked by total quiz attempts.</p>
                </div>
                <span className="admin-chip">
                  {stats?.subjectAttempts.length ?? 0} active
                </span>
              </div>

              {!stats || stats.subjectAttempts.length === 0 ? (
                <div className="admin-empty">
                  <i className="fas fa-chart-simple" /> No quiz attempts recorded
                  yet.
                </div>
              ) : (
                <div className="admin-table-scroll short">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th>Attempts</th>
                        <th>Avg score</th>
                        <th>Score bar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.subjectAttempts.map((row) => (
                        <tr key={row.subject}>
                          <td className="admin-strong">{row.subject}</td>
                          <td>{row.count}</td>
                          <td>
                            <span className="admin-score">
                              {row.avg_score} / 15
                            </span>
                          </td>
                          <td style={{ width: "28%" }}>
                            <div className="admin-bar-track slim">
                              <div
                                className="admin-bar-fill violet"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.round((row.avg_score / 15) * 100)
                                  )}%`,
                                }}
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h3>
                    <i className="fas fa-database" /> Question bank
                  </h3>
                  <p>Live catalog and verified bank version.</p>
                </div>
              </div>

              <div className="admin-bank-stats">
                <div>
                  <span>Live subjects</span>
                  <strong>{subjects.length}</strong>
                </div>
                <div>
                  <span>Verified questions</span>
                  <strong>{stats?.bankVersion?.verifiedQuestions ?? 2190}</strong>
                </div>
                <div>
                  <span>Bank version</span>
                  <strong className="mono">
                    {stats?.bankVersion?.version?.slice(0, 12) || "live"}
                  </strong>
                </div>
                <div>
                  <span>Cached pools</span>
                  <strong>{stats?.cacheEntries ?? 0}</strong>
                </div>
                <div>
                  <span>Total likes</span>
                  <strong>{stats?.totalLikes ?? 0}</strong>
                </div>
                <div>
                  <span>Comments</span>
                  <strong>{stats?.totalComments ?? 0}</strong>
                </div>
              </div>
            </div>
          </div>

          <div className="admin-card">
            <div className="admin-card-head">
              <div>
                <h3>
                  <i className="fas fa-layer-group" /> Subject catalog
                </h3>
                <p>Every live subject available to learners.</p>
              </div>
              <span className="admin-chip">{subjects.length} subjects</span>
            </div>

            <div className="admin-subject-grid">
              {subjects.map((s) => {
                const attempt = subjectAttemptMap.get(s.name.toLowerCase());
                return (
                  <Link
                    className="admin-subject-card"
                    key={s.slug}
                    href={`/s/${s.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="admin-subject-icon">
                      <i
                        className={`fa-solid ${
                          s.icon || getSubjectIcon(s.slug)
                        }`}
                      />
                    </span>
                    <div>
                      <strong>{s.name}</strong>
                      <small>
                        {s.count} questions
                        {attempt ? ` · ${attempt.count} attempts` : ""}
                      </small>
                    </div>
                    <i className="fas fa-arrow-up-right-from-square admin-subject-open" />
                  </Link>
                );
              })}
            </div>
          </div>
        </section>

        <AdminShareLinks subjects={subjects} />

        <footer className="admin-footer">
          <span>Success Academy · UTME LAB Admin</span>
          <span>All timestamps shown in UTC · 2026</span>
        </footer>
      </main>
    </div>
  );
}
