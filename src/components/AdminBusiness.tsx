import type { WeeklyStanding } from "@/lib/types";
import type { AdminBusinessStats } from "@/lib/admin";
import { reconcilePayment } from "@/app/admin/actions";
import {
  PLAN_META,
  formatNaira,
  paymentPurposeLabel,
  type PlanKind,
} from "@/lib/monetization-shared";

interface Props {
  business: AdminBusinessStats;
  weekly: {
    weekKey: string;
    weekLabel: string;
    top: WeeklyStanding[];
    totalPlayers: number;
  };
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatStamp(value: string): string {
  const raw = (value || "").trim();
  if (!raw) return "—";
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(" ", "T")}Z`
    : raw;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return raw;
  const day = date.getUTCDate();
  const month = MONTHS[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hh}:${mm} UTC`;
}

function initials(name: string): string {
  const parts = (name || "Guest").trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0).toUpperCase()).join("") || "G";
}

function passLabel(kind: string): string {
  if (kind === "day" || kind === "week" || kind === "month") {
    const plan: PlanKind = kind;
    return PLAN_META[plan].label;
  }
  return "";
}

function paymentStatusClass(status: string): string {
  if (status === "success") return "is-success";
  if (status === "pending") return "is-pending";
  return "is-failed";
}

function paymentStatusLabel(status: string): string {
  if (status === "success") return "Successful";
  if (status === "pending") return "Pending";
  if (status === "abandoned") return "Abandoned";
  if (status === "reversed") return "Reversed";
  if (status === "failed") return "Failed";
  return status || "Unknown";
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

function MiniStat({
  label,
  value,
  hint,
  tone = "violet",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "violet" | "cyan" | "lime" | "gold" | "pink" | "plain";
}) {
  return (
    <div className={`admin-mini-stat tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

export function AdminBusiness({ business, weekly }: Props) {
  const { payments, purposes, recentPayments, wallets, users, passes, trials, mock, rewards, recentLearners } =
    business;

  const maxPurposeAmount = Math.max(
    1,
    ...purposes.map((row) => row.amountKobo)
  );
  const ringDegrees = Math.max(0, Math.min(100, payments.successRate)) * 3.6;

  return (
    <>
      <section id="revenue" className="admin-section">
        <SectionHead
          eyebrow="Money"
          title="Revenue & Payments"
          description="Paystack collections, payment health, product mix and live settlement activity."
          icon="fa-chart-pie"
        />

        <div className="admin-money-layout">
          <div className="admin-revenue-hero">
            <div className="admin-revenue-hero-glow" aria-hidden="true" />
            <span className="admin-eyebrow light">
              <i className="fas fa-sack-dollar" /> Paystack collected
            </span>
            <strong>{formatNaira(payments.paystackCollectedKobo)}</strong>
            <p>
              {payments.paystackSuccessCount.toLocaleString("en-NG")} successful
              Paystack payment{payments.paystackSuccessCount === 1 ? "" : "s"}
              {payments.testCollectedKobo > 0
                ? ` · ${formatNaira(payments.testCollectedKobo)} in test-mode previews`
                : ""}
            </p>
            <div className="admin-revenue-hero-foot">
              <span>
                <i className="fas fa-wallet" /> Wallet balances{" "}
                {formatNaira(wallets.totalBalanceKobo)}
              </span>
              <span>
                <i className="fas fa-circle-check" />{" "}
                {payments.successRate}% success rate
              </span>
            </div>
          </div>

          <div className="admin-period-grid">
            <div className="admin-period-card">
              <span>Today</span>
              <strong>{formatNaira(payments.collectedTodayKobo)}</strong>
              <small>since 00:00 UTC</small>
            </div>
            <div className="admin-period-card">
              <span>Last 7 days</span>
              <strong>{formatNaira(payments.collected7Kobo)}</strong>
              <small>rolling week</small>
            </div>
            <div className="admin-period-card">
              <span>Last 30 days</span>
              <strong>{formatNaira(payments.collected30Kobo)}</strong>
              <small>rolling month</small>
            </div>
          </div>
        </div>

        <div className="admin-grid-2">
          <div className="admin-card">
            <div className="admin-card-head">
              <div>
                <h3>
                  <i className="fas fa-heart-pulse" /> Payment health
                </h3>
                <p>Every checkout intent across all time.</p>
              </div>
              <span className="admin-chip">
                {payments.totalCount.toLocaleString("en-NG")} total
              </span>
            </div>

            <div className="admin-health">
              <div
                className="admin-ring"
                style={{
                  background: `conic-gradient(var(--adm-lime) ${ringDegrees}deg, rgba(148, 163, 255, 0.14) 0deg)`,
                }}
                role="img"
                aria-label={`${payments.successRate}% of payments successful`}
              >
                <div>
                  <strong>{payments.successRate}%</strong>
                  <span>success</span>
                </div>
              </div>
              <div className="admin-health-legend">
                <div>
                  <span className="admin-dot success" />
                  <span>Successful</span>
                  <strong>{payments.successCount}</strong>
                </div>
                <div>
                  <span className="admin-dot pending" />
                  <span>Pending</span>
                  <strong>{payments.pendingCount}</strong>
                </div>
                <div>
                  <span className="admin-dot failed" />
                  <span>Failed / abandoned</span>
                  <strong>{payments.failedCount}</strong>
                </div>
              </div>
            </div>

            <div className="admin-inline-stats">
              <div>
                <span>Wallet liability</span>
                <strong>{formatNaira(wallets.totalBalanceKobo)}</strong>
                <small>{wallets.fundedWallets} funded wallets</small>
              </div>
              <div>
                <span>Gross collections</span>
                <strong>{formatNaira(payments.collectedTotalKobo)}</strong>
                <small>all successful payments</small>
              </div>
            </div>
          </div>

          <div className="admin-card">
            <div className="admin-card-head">
              <div>
                <h3>
                  <i className="fas fa-layer-group" /> Product mix
                </h3>
                <p>Where successful payment value comes from.</p>
              </div>
            </div>

            {purposes.length === 0 ? (
              <div className="admin-empty">
                <i className="fas fa-receipt" /> No successful payments yet.
              </div>
            ) : (
              <div className="admin-bars">
                {purposes.map((row) => {
                  const width = Math.max(
                    row.amountKobo > 0 ? 4 : 0,
                    Math.round((row.amountKobo / maxPurposeAmount) * 100)
                  );
                  return (
                    <div className="admin-bar-row" key={row.purpose}>
                      <div className="admin-bar-label">
                        <span>{paymentPurposeLabel(row.purpose)}</span>
                        <span>
                          {row.count} sale{row.count === 1 ? "" : "s"} ·{" "}
                          <strong>{formatNaira(row.amountKobo)}</strong>
                        </span>
                      </div>
                      <div className="admin-bar-track">
                        <div
                          className="admin-bar-fill"
                          style={{ width: `${width}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="admin-card admin-table-card">
          <div className="admin-card-head">
            <div>
              <h3>
                <i className="fas fa-receipt" /> Recent payments
              </h3>
              <p>Latest checkout attempts, newest first.</p>
            </div>
            <span className="admin-chip">
              {recentPayments.length} shown
            </span>
          </div>

          {recentPayments.length === 0 ? (
            <div className="admin-empty">
              <i className="fas fa-credit-card" /> No payment attempts recorded yet.
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Learner</th>
                    <th>Product</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>When</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {recentPayments.map((row) => (
                    <tr key={row.reference}>
                      <td>
                        <span className="admin-ref" title={row.reference}>
                          {row.reference}
                        </span>
                        <small className="admin-subtle">
                          {row.provider === "test" ? "Test mode" : "Paystack"}
                        </small>
                      </td>
                      <td>
                        <span className="admin-person">
                          <span className="admin-avatar small">
                            {initials(row.nickname)}
                          </span>
                          {row.nickname}
                        </span>
                      </td>
                      <td>{paymentPurposeLabel(row.purpose)}</td>
                      <td className="admin-money">
                        {formatNaira(row.amountKobo)}
                      </td>
                      <td>
                        <span
                          className={`admin-status ${paymentStatusClass(
                            row.status
                          )}`}
                        >
                          {paymentStatusLabel(row.status)}
                        </span>
                      </td>
                      <td className="admin-when">
                        {formatStamp(row.paidAt || row.createdAt)}
                      </td>
                      <td>
                        {row.status === "pending" &&
                        row.provider !== "test" ? (
                          <form action={reconcilePayment}>
                            <input
                              type="hidden"
                              name="reference"
                              value={row.reference}
                            />
                            <button
                              type="submit"
                              className="admin-btn tiny"
                              title="Verify this pending payment with Paystack and settle it if successful"
                            >
                              <i className="fas fa-rotate" /> Verify
                            </button>
                          </form>
                        ) : (
                          <span className="admin-subtle">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section id="learners" className="admin-section">
        <SectionHead
          eyebrow="Community"
          title="Learners & Access"
          description="Signups, active passes, free-trial consumption, mock participation and weekly cash rewards."
          icon="fa-users"
        />

        <div className="admin-mini-grid">
          <MiniStat
            label="Total learners"
            value={users.total.toLocaleString("en-NG")}
            hint={`+${users.today} today · +${users.week} this week`}
            tone="violet"
          />
          <MiniStat
            label="Active passes"
            value={passes.activeTotal.toLocaleString("en-NG")}
            hint={`${passes.activeUsers} learners with unlimited access`}
            tone="lime"
          />
          <MiniStat
            label="Free trials today"
            value={trials.today.toLocaleString("en-NG")}
            hint={`${trials.total.toLocaleString("en-NG")} consumed all time`}
            tone="cyan"
          />
          <MiniStat
            label="Mock attempts"
            value={mock.total.toLocaleString("en-NG")}
            hint={`+${mock.today} today · +${mock.week} this week`}
            tone="gold"
          />
        </div>

        <div className="admin-grid-2">
          <div className="admin-card">
            <div className="admin-card-head">
              <div>
                <h3>
                  <i className="fas fa-user-plus" /> Recent learners
                </h3>
                <p>Newest anonymous learner profiles and their wallet status.</p>
              </div>
              <span className="admin-chip">{users.month} in 30 days</span>
            </div>

            {recentLearners.length === 0 ? (
              <div className="admin-empty">
                <i className="fas fa-user" /> No learners yet.
              </div>
            ) : (
              <div className="admin-people">
                {recentLearners.map((learner) => {
                  const label = passLabel(learner.activePass);
                  return (
                    <div className="admin-person-row" key={learner.userId}>
                      <span className="admin-avatar">
                        {initials(learner.nickname)}
                      </span>
                      <div className="admin-person-copy">
                        <strong>{learner.nickname}</strong>
                        <small>Joined {formatStamp(learner.joinedAt)}</small>
                      </div>
                      <div className="admin-person-meta">
                        <span className="admin-wallet-pill">
                          {formatNaira(learner.balanceKobo)}
                        </span>
                        {label ? (
                          <span className="admin-status is-success">
                            {label}
                          </span>
                        ) : (
                          <span className="admin-status is-neutral">
                            Free plan
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="admin-card">
            <div className="admin-card-head">
              <div>
                <h3>
                  <i className="fas fa-ranking-star" /> This week&apos;s podium
                </h3>
                <p>
                  {weekly.weekLabel} · {weekly.totalPlayers} player
                  {weekly.totalPlayers === 1 ? "" : "s"}
                </p>
              </div>
              <span className="admin-chip">30 / 20 / 10 pts</span>
            </div>

            {weekly.top.length === 0 ? (
              <div className="admin-empty">
                <i className="fas fa-trophy" /> No mock entries this week yet.
              </div>
            ) : (
              <div className="admin-podium-list">
                {weekly.top.map((row) => (
                  <div
                    className={`admin-podium-row rank-${row.rank}`}
                    key={`${row.rank}-${row.nickname}`}
                  >
                    <span className="admin-medal">
                      {row.rank === 1 ? "🥇" : row.rank === 2 ? "🥈" : "🥉"}
                    </span>
                    <div className="admin-person-copy">
                      <strong>{row.nickname}</strong>
                      <small>
                        {row.score}/{row.total} · {row.percent}%
                      </small>
                    </div>
                    <span className="admin-points">+{row.points} pts</span>
                  </div>
                ))}
              </div>
            )}

            <div className="admin-divider" />

            <div className="admin-inline-stats compact">
              <div>
                <span>Active access mix</span>
                <strong>
                  {passes.activeDay} day · {passes.activeWeek} week ·{" "}
                  {passes.activeMonth} month
                </strong>
                <small>current live passes</small>
              </div>
              <div>
                <span>Rewards paid</span>
                <strong>{formatNaira(rewards.totalPaidKobo)}</strong>
                <small>
                  {rewards.payoutCount} weekly payout
                  {rewards.payoutCount === 1 ? "" : "s"}
                </small>
              </div>
            </div>
          </div>
        </div>

        {rewards.recent.length > 0 && (
          <div className="admin-card admin-table-card">
            <div className="admin-card-head">
              <div>
                <h3>
                  <i className="fas fa-gift" /> Recent weekly reward payouts
                </h3>
                <p>Idempotent wallet credits for completed weeks.</p>
              </div>
              <span className="admin-chip">
                {formatNaira(rewards.totalPaidKobo)} paid
              </span>
            </div>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Week</th>
                    <th>Rank</th>
                    <th>Winner</th>
                    <th>Reward</th>
                    <th>Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {rewards.recent.map((payout) => (
                    <tr key={`${payout.weekKey}-${payout.rank}`}>
                      <td className="admin-when">{payout.weekKey}</td>
                      <td>
                        <span className={`admin-rank rank-${payout.rank}`}>
                          #{payout.rank}
                        </span>
                      </td>
                      <td>{payout.nickname}</td>
                      <td className="admin-money">
                        {formatNaira(payout.amountKobo)}
                      </td>
                      <td className="admin-when">
                        {formatStamp(payout.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

export default AdminBusiness;
