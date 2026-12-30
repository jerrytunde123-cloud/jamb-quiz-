/**
 * Jambmax.com partner placement shown on score/result dashboards.
 *
 * Kept isolated so a result view renders at most one instance — no stacked
 * ads or competing calls to action around the score/review content.
 */
interface Props {
  href?: string;
  brand?: string;
  copy?: string;
  subline?: string;
  cta?: string;
}

export function SponsorBanner({
  href = "https://jambmax.com",
  brand = "Jambmax.com",
  copy = "JAMB Expo & Assistance",
  subline = "Trusted 2027 JAMB assistance — questions & answers before your exam.",
  cta = "Visit Jambmax.com",
}: Props) {
  return (
    <aside
      className="sponsor-banner sponsor-banner-jambmax"
      aria-label={`${brand} — ${copy}`}
    >
      <a
        className="sponsor-banner-link"
        href={href}
        target="_blank"
        rel="noopener noreferrer sponsored"
      >
        <span className="sponsor-logo" aria-hidden="true">
          <i className="fas fa-bolt" />
        </span>
        <span className="sponsor-text">
          <span className="sponsor-brand-row">
            <span className="sponsor-brand">{brand}</span>
            <span className="sponsor-tag">JAMB EXPO</span>
          </span>
          <span className="sponsor-copy">{copy}</span>
          <span className="sponsor-sub">{subline}</span>
        </span>
        <span className="sponsor-cta">
          {cta} <span className="sponsor-arrow" aria-hidden="true">↗</span>
        </span>
      </a>
    </aside>
  );
}
