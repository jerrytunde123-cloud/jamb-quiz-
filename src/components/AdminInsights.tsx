import type { SubjectSummary } from "@/lib/types";
import type { AdminInsights } from "@/lib/analytics";

interface Props {
  insights: AdminInsights;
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

function formatStamp(value: string): string {
  if (!value) return "—";
  return `${value.slice(0, 16).replace("T", " ")} UTC`;
}

function platformLabel(platform: string): string {
  if (platform === "whatsapp") return "WhatsApp";
  if (platform === "telegram") return "Telegram";
  if (platform === "copy") return "Copied link";
  return platform || "Other";
}

function platformColor(platform: string): string {
  if (platform === "whatsapp") return "#25d366";
  if (platform === "telegram") return "#229ed9";
  return "var(--primary)";
}

function kindLabel(kind: string): string {
  if (kind === "result") return "Quiz result";
  if (kind === "subject") return "Subject link";
  return kind || "Share";
}

const cardStyle: React.CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
  padding: 18,
  textAlign: "center",
};

const tableStyle: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: 13,
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
};

const thStyle: React.CSSProperties = {
  padding: "10px 14px",
  textAlign: "left",
  color: "var(--muted)",
  fontWeight: 600,
  whiteSpace: "nowrap",
};

const tdStyle: React.CSSProperties = {
  padding: "10px 14px",
  borderTop: "1px solid var(--border)",
  verticalAlign: "top",
};

function Stat({
  label,
  value,
  hint,
  color = "var(--primary)",
}: {
  label: string;
  value: number | string;
  hint?: string;
  color?: string;
}) {
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 26, fontWeight: 800, color }}>{value}</div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
        {label}
      </div>
      {hint ? (
        <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>
          {hint}
        </div>
      ) : null}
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
  const maxViews = Math.max(1, ...traffic.daily.map((row) => row.views));

  return (
    <>
      <section style={{ marginBottom: 34 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <h4 style={{ fontSize: 15, margin: 0, color: "var(--text)" }}>
            <i
              className="fas fa-chart-line"
              style={{ marginRight: 8, color: "var(--primary)" }}
            />
            Website Traffic
          </h4>
          <span className="muted small">
            Overall + per day · days shown in UTC
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
            gap: 12,
            marginBottom: 18,
          }}
        >
          <Stat label="Total Page Views" value={traffic.totalViews} />
          <Stat
            label="Unique Visitors"
            value={traffic.uniqueVisitors}
            color="var(--accent)"
          />
          <Stat
            label="Views Today"
            value={traffic.viewsToday}
            hint="since 00:00 UTC"
          />
          <Stat
            label="Visitors Today"
            value={traffic.visitorsToday}
            hint="since 00:00 UTC"
            color="var(--accent)"
          />
          <Stat label="Last 7 Days" value={traffic.views7} hint="page views" />
          <Stat
            label="Visitors · 7 Days"
            value={traffic.visitors7}
            color="var(--accent)"
          />
          <Stat label="Last 30 Days" value={traffic.views30} hint="page views" />
          <Stat
            label="Visitors · 30 Days"
            value={traffic.visitors30}
            color="var(--accent)"
          />
        </div>

        {traffic.totalViews === 0 ? (
          <div
            style={{
              ...cardStyle,
              textAlign: "left",
              color: "var(--muted)",
              fontSize: 13,
            }}
          >
            <i className="fas fa-info-circle" style={{ marginRight: 8 }} />
            No traffic recorded yet. Page views start appearing here after the
            first visit to the public site.
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: 16,
              alignItems: "start",
            }}
          >
            <div style={{ overflowX: "auto", maxHeight: 430, overflowY: "auto" }}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={thStyle}>Day</th>
                    <th style={thStyle}>Views</th>
                    <th style={thStyle}>Visitors</th>
                    <th style={{ ...thStyle, width: "32%" }}>Trend</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((row) => (
                    <tr key={row.date}>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                        {formatDay(row.date)}
                      </td>
                      <td style={tdStyle}>{row.views}</td>
                      <td style={tdStyle}>{row.visitors}</td>
                      <td style={tdStyle}>
                        <div
                          style={{
                            height: 6,
                            background: "var(--border)",
                            borderRadius: 999,
                            overflow: "hidden",
                          }}
                        >
                          <div
                            style={{
                              width: `${Math.max(
                                row.views > 0 ? 4 : 0,
                                Math.round((row.views / maxViews) * 100)
                              )}%`,
                              height: "100%",
                              background: "var(--primary-gradient)",
                              borderRadius: 999,
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h5
                style={{
                  fontSize: 13,
                  margin: "0 0 8px",
                  color: "var(--muted)",
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                }}
              >
                Busiest Pages
              </h5>
              {traffic.topPages.length === 0 ? (
                <p className="muted small">No pages recorded yet.</p>
              ) : (
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Page</th>
                      <th style={{ ...thStyle, textAlign: "right" }}>Views</th>
                    </tr>
                  </thead>
                  <tbody>
                    {traffic.topPages.map((page) => (
                      <tr key={page.path}>
                        <td
                          style={{
                            ...tdStyle,
                            fontFamily: "monospace",
                            fontSize: 12,
                            wordBreak: "break-all",
                          }}
                        >
                          {page.path}
                        </td>
                        <td
                          style={{
                            ...tdStyle,
                            textAlign: "right",
                            fontWeight: 700,
                          }}
                        >
                          {page.views}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </section>

      <section style={{ marginBottom: 34 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <h4 style={{ fontSize: 15, margin: 0, color: "var(--text)" }}>
            <i
              className="fas fa-share-nodes"
              style={{ marginRight: 8, color: "var(--primary)" }}
            />
            User Shares
          </h4>
          <span className="muted small">
            Every WhatsApp, Telegram and copy-link tap
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
            gap: 12,
            marginBottom: 16,
          }}
        >
          <Stat label="Total Shares" value={shareSummary.total} />
          <Stat
            label="WhatsApp"
            value={shareSummary.whatsapp}
            color="#25d366"
          />
          <Stat
            label="Telegram"
            value={shareSummary.telegram}
            color="#229ed9"
          />
          <Stat label="Copied Links" value={shareSummary.copy} />
          <Stat
            label="Shares Today"
            value={shareSummary.today}
            hint="since 00:00 UTC"
            color="var(--accent)"
          />
        </div>

        {shares.length === 0 ? (
          <div
            style={{
              ...cardStyle,
              textAlign: "left",
              color: "var(--muted)",
              fontSize: 13,
            }}
          >
            <i className="fas fa-info-circle" style={{ marginRight: 8 }} />
            No shares recorded yet.
          </div>
        ) : (
          <div style={{ overflowX: "auto", maxHeight: 430, overflowY: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>When</th>
                  <th style={thStyle}>Platform</th>
                  <th style={thStyle}>Subject</th>
                  <th style={thStyle}>Type</th>
                  <th style={thStyle}>Shared Message</th>
                </tr>
              </thead>
              <tbody>
                {shares.map((share) => (
                  <tr key={share.id}>
                    <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                      {formatStamp(share.created_at)}
                    </td>
                    <td style={tdStyle}>
                      <span
                        style={{
                          color: platformColor(share.platform),
                          fontWeight: 700,
                          fontSize: 12,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {platformLabel(share.platform)}
                      </span>
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                      {subjectLabel(share.subject)}
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                      {kindLabel(share.kind)}
                    </td>
                    <td
                      style={{
                        ...tdStyle,
                        fontSize: 12,
                        color: "var(--muted)",
                        maxWidth: 380,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}
                    >
                      {share.message || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section style={{ marginBottom: 34 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <h4 style={{ fontSize: 15, margin: 0, color: "var(--text)" }}>
            <i
              className="fas fa-comments"
              style={{ marginRight: 8, color: "var(--primary)" }}
            />
            User Comments
          </h4>
          <span className="muted small">Latest 40 comments across all subjects</span>
        </div>

        {comments.length === 0 ? (
          <div
            style={{
              ...cardStyle,
              textAlign: "left",
              color: "var(--muted)",
              fontSize: 13,
            }}
          >
            <i className="fas fa-info-circle" style={{ marginRight: 8 }} />
            No comments have been posted yet.
          </div>
        ) : (
          <div style={{ overflowX: "auto", maxHeight: 430, overflowY: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>When</th>
                  <th style={thStyle}>Name</th>
                  <th style={thStyle}>Subject</th>
                  <th style={thStyle}>Comment</th>
                </tr>
              </thead>
              <tbody>
                {comments.map((comment) => (
                  <tr key={comment.id}>
                    <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                      {formatStamp(comment.created_at)}
                    </td>
                    <td style={{ ...tdStyle, fontWeight: 700, whiteSpace: "nowrap" }}>
                      {comment.name}
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                      {subjectLabel(comment.subject)}
                    </td>
                    <td
                      style={{
                        ...tdStyle,
                        maxWidth: 480,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}
                    >
                      {comment.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

export default AdminInsights;
