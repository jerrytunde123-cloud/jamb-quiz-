import type { SubjectSummary } from "@/lib/types";
import type { AdminInsights as AdminInsightsData } from "@/lib/analytics";

interface Props {
  insights: AdminInsightsData;
  subjects: SubjectSummary[];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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

function formatDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

function formatShortDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

function formatStamp(value: string): string {
  const raw = (value || "").trim();
  if (!raw) return "—";
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(" ", "T")}Z`
    : raw;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return raw;
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${hh}:${mm} UTC`;
}

function platformLabel(platform: string): string {
  if (platform === "whatsapp") return "WhatsApp";
  if (platform === "telegram") return "Telegram";
  if (platform === "copy") return "Copied link";
  return platform || "Other";
}

function platformClass(platform: string): string {
  if (platform === "whatsapp") return "is-whatsapp";
  if (platform === "telegram") return "is-telegram";
  return "is-copy";
}

function kindLabel(kind: string): string {
  if (kind === "result") return "Quiz result";
  if (kind === "subject") return "Subject link";
  return kind || "Share";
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

function InsightStat({
  label,
  value,
  hint,
  tone = "plain",
}: {
  label: string;
  value: number | string;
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

export function AdminInsights({ insights, subjects }: Props) {
  const { traffic, comments, shares, shareSummary } = insights;

  const nameBySlug = new Map<string, string>();
  for (const subject of subjects) {
    nameBySlug.set(subject.slug.toLowerCase(), subject.name);
  }

  function subjectLabel(slug: string): string {
    if (!slug) return "General";
    const known = nameBySlug.get(slug.toLowerCase());
    if (known) return known;
    return slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }

  const daily = [...traffic.daily].reverse();
  const chronological = [...traffic.daily];
  const maxViews = Math.max(1, ...chronological.map((row) => row.views));

  return (
    <>
      <section id="traffic" className="admin-section">
        <SectionHead
          eyebrow="Analytics"
          title="Website Traffic"
          description="First-party page views and unique visitors across the public site. Days are grouped in UTC."
          icon="fa-chart-line"
        />

        <div className="admin-mini-grid">
          <InsightStat
            label="Total page views"
            value={traffic.totalViews.toLocaleString("en-NG")}
            tone="violet"
          />
          <InsightStat
            label="Unique visitors"
            value={traffic.uniqueVisitors.toLocaleString("en-NG")}
            tone="cyan"
          />
          <InsightStat
            label="Views today"
            value={traffic.viewsToday.toLocaleString("en-NG")}
            hint="since 00:00 UTC"
            tone="gold"
          />
          <InsightStat
            label="Visitors today"
            value={traffic.visitorsToday.toLocaleString("en-NG")}
            hint="since 00:00 UTC"
            tone="lime"
          />
          <InsightStat
            label="Views · 7 days"
            value={traffic.views7.toLocaleString("en-NG")}
            tone="violet"
          />
          <InsightStat
            label="Visitors · 7 days"
            value={traffic.visitors7.toLocaleString("en-NG")}
            tone="cyan"
          />
          <InsightStat
            label="Views · 30 days"
            value={traffic.views30.toLocaleString("en-NG")}
            tone="gold"
          />
          <InsightStat
            label="Visitors · 30 days"
            value={traffic.visitors30.toLocaleString("en-NG")}
            tone="lime"
          />
        </div>

        {traffic.totalViews === 0 ? (
          <div className="admin-card">
            <div className="admin-empty">
              <i className="fas fa-chart-simple" /> No traffic recorded yet. Page
              views appear here after the first visit to the public site.
            </div>
          </div>
        ) : (
          <>
            <div className="admin-card admin-chart-card">
              <div className="admin-card-head">
                <div>
                  <h3>
                    <i className="fas fa-chart-column" /> 30-day page views
                  </h3>
                  <p>Hover or tap a bar for visitors and the exact date.</p>
                </div>
                <span className="admin-chip">
                  Peak {maxViews.toLocaleString("en-NG")} views/day
                </span>
              </div>

              <div className="admin-chart-scroll">
                <div className="admin-chart">
                  {chronological.map((row) => {
                    const height = Math.round((row.views / maxViews) * 100);
                    return (
                      <div
                        className="admin-chart-col"
                        key={row.date}
                        title={`${formatDay(row.date)} · ${row.views} views · ${row.visitors} visitors`}
                      >
                        <div className="admin-chart-bar-wrap">
                          <div
                            className={`admin-chart-bar ${
                              row.views === 0 ? "is-zero" : ""
                            }`}
                            style={{
                              height: `${Math.max(
                                row.views > 0 ? 5 : 2,
                                height
                              )}%`,
                            }}
                          />
                        </div>
                        <span className="admin-chart-label">
                          {row.date.slice(8)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="admin-chart-foot">
                <span>{formatShortDay(chronological[0]?.date || "")}</span>
                <span className="admin-chart-legend">
                  <i className="fas fa-square" /> Page views (UTC days)
                </span>
                <span>
                  {formatShortDay(chronological[chronological.length - 1]?.date || "")}
                </span>
              </div>
            </div>

            <div className="admin-grid-2">
              <div className="admin-card">
                <div className="admin-card-head">
                  <div>
                    <h3>
                      <i className="fas fa-fire" /> Busiest pages
                    </h3>
                    <p>Top public pages by all-time views.</p>
                  </div>
                </div>

                {traffic.topPages.length === 0 ? (
                  <div className="admin-empty">
                    <i className="fas fa-link" /> No pages recorded yet.
                  </div>
                ) : (
                  <div className="admin-page-list">
                    {traffic.topPages.map((page, index) => {
                      const width = Math.max(
                        4,
                        Math.round((page.views / maxViews) * 100)
                      );
                      return (
                        <div className="admin-page-row" key={page.path}>
                          <span className="admin-page-rank">{index + 1}</span>
                          <div className="admin-page-copy">
                            <code>{page.path}</code>
                            <div className="admin-bar-track slim">
                              <div
                                className="admin-bar-fill cyan"
                                style={{ width: `${width}%` }}
                              />
                            </div>
                          </div>
                          <strong>{page.views.toLocaleString("en-NG")}</strong>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="admin-card admin-table-card">
                <div className="admin-card-head">
                  <div>
                    <h3>
                      <i className="fas fa-calendar-days" /> Daily breakdown
                    </h3>
                    <p>Last 30 UTC days, newest first.</p>
                  </div>
                </div>
                <div className="admin-table-scroll short">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Day</th>
                        <th>Views</th>
                        <th>Visitors</th>
                        <th>Trend</th>
                      </tr>
                    </thead>
                    <tbody>
                      {daily.map((row) => (
                        <tr key={row.date}>
                          <td className="admin-when">{formatDay(row.date)}</td>
                          <td>{row.views}</td>
                          <td>{row.visitors}</td>
                          <td style={{ width: "32%" }}>
                            <div className="admin-bar-track slim">
                              <div
                                className="admin-bar-fill gold"
                                style={{
                                  width: `${Math.max(
                                    row.views > 0 ? 4 : 0,
                                    Math.round((row.views / maxViews) * 100)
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
              </div>
            </div>
          </>
        )}
      </section>

      <section id="shares" className="admin-section">
        <SectionHead
          eyebrow="Growth"
          title="User Shares"
          description="Every WhatsApp, Telegram and copy-link action tracked from the public site."
          icon="fa-share-nodes"
        />

        <div className="admin-mini-grid">
          <InsightStat
            label="Total shares"
            value={shareSummary.total.toLocaleString("en-NG")}
            tone="violet"
          />
          <InsightStat
            label="WhatsApp"
            value={shareSummary.whatsapp.toLocaleString("en-NG")}
            tone="lime"
          />
          <InsightStat
            label="Telegram"
            value={shareSummary.telegram.toLocaleString("en-NG")}
            tone="cyan"
          />
          <InsightStat
            label="Copied links"
            value={shareSummary.copy.toLocaleString("en-NG")}
            tone="gold"
          />
          <InsightStat
            label="Shares today"
            value={shareSummary.today.toLocaleString("en-NG")}
            hint="since 00:00 UTC"
            tone="pink"
          />
        </div>

        <div className="admin-card admin-table-card">
          <div className="admin-card-head">
            <div>
              <h3>
                <i className="fas fa-paper-plane" /> Recent shares
              </h3>
              <p>Newest share-button taps across all platforms.</p>
            </div>
            <span className="admin-chip">{shares.length} shown</span>
          </div>

          {shares.length === 0 ? (
            <div className="admin-empty">
              <i className="fas fa-share-nodes" /> No shares recorded yet.
            </div>
          ) : (
            <div className="admin-table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Platform</th>
                    <th>Subject</th>
                    <th>Type</th>
                    <th>Shared message</th>
                  </tr>
                </thead>
                <tbody>
                  {shares.map((share) => (
                    <tr key={share.id}>
                      <td className="admin-when">
                        {formatStamp(share.created_at)}
                      </td>
                      <td>
                        <span
                          className={`admin-platform ${platformClass(
                            share.platform
                          )}`}
                        >
                          {platformLabel(share.platform)}
                        </span>
                      </td>
                      <td>{subjectLabel(share.subject)}</td>
                      <td>{kindLabel(share.kind)}</td>
                      <td className="admin-message">
                        {share.message || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section id="comments" className="admin-section">
        <SectionHead
          eyebrow="Community"
          title="User Comments"
          description="The latest 40 comments posted across subject pages."
          icon="fa-comments"
        />

        <div className="admin-card admin-table-card">
          <div className="admin-card-head">
            <div>
              <h3>
                <i className="fas fa-comment-dots" /> Recent comments
              </h3>
              <p>Newest learner feedback and discussion.</p>
            </div>
            <span className="admin-chip">{comments.length} shown</span>
          </div>

          {comments.length === 0 ? (
            <div className="admin-empty">
              <i className="fas fa-comments" /> No comments have been posted yet.
            </div>
          ) : (
            <div className="admin-table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Name</th>
                    <th>Subject</th>
                    <th>Comment</th>
                  </tr>
                </thead>
                <tbody>
                  {comments.map((comment) => (
                    <tr key={comment.id}>
                      <td className="admin-when">
                        {formatStamp(comment.created_at)}
                      </td>
                      <td className="admin-strong">{comment.name}</td>
                      <td>{subjectLabel(comment.subject)}</td>
                      <td className="admin-message">{comment.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </>
  );
}

export default AdminInsights;
