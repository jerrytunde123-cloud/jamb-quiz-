"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import type { SubjectSummary } from "@/lib/types";
import { getSubjectIcon } from "@/lib/subjects";

const subscribeNoop = () => () => {};
const getBrowserOrigin = () => window.location.origin;
const getServerOrigin = () => "";

export function AdminShareLinks({ subjects }: { subjects: SubjectSummary[] }) {
  const [filter, setFilter] = useState("");
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const origin = useSyncExternalStore(
    subscribeNoop,
    getBrowserOrigin,
    getServerOrigin
  );

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q)
    );
  }, [subjects, filter]);

  function linkFor(slug: string): string {
    return origin ? `${origin}/s/${slug}` : `/s/${slug}`;
  }

  function shareTextFor(s: SubjectSummary): string {
    return `🔥 Practice JAMB & WAEC 2027 ${s.name} questions (15 questions · 5 mins) on Success Academy UTME LAB!\n\nTake the challenge here 👉 ${linkFor(s.slug)}`;
  }

  async function handleCopy(slug: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug(null), 1800);
    } catch {
      window.prompt("Copy link:", url);
    }
  }

  async function handleCopyAll() {
    if (!origin || filtered.length === 0) return;
    const text = filtered
      .map((s) => `${s.name}: ${linkFor(s.slug)}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      window.prompt("Copy all links:", text);
    }
  }

  return (
    <section id="share-center" className="admin-section">
      <div className="admin-section-head">
        <div>
          <span className="admin-eyebrow">
            <i className="fas fa-bullhorn" /> Distribution
          </span>
          <h2>Share Link Studio</h2>
          <p>
            Copy or blast any subject challenge link straight to WhatsApp,
            Telegram groups and study communities.
          </p>
        </div>
      </div>

      <div className="admin-share-toolbar">
        <label className="admin-search">
          <i className="fas fa-magnifying-glass" />
          <span className="sr-only">Filter subjects</span>
          <input
            type="text"
            placeholder="Filter subjects or slugs…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <div className="admin-share-toolbar-right">
          <span className="admin-chip">
            {filtered.length} of {subjects.length} subjects
          </span>
          <button
            type="button"
            onClick={handleCopyAll}
            disabled={!origin || filtered.length === 0}
            className="admin-btn"
            title="Copy all filtered subject links"
          >
            <i className={`fas ${copiedAll ? "fa-check" : "fa-copy"}`} />
            {copiedAll ? "All copied!" : "Copy all links"}
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="admin-card">
          <div className="admin-empty">
            <i className="fas fa-magnifying-glass" /> No subjects match “{filter}”.
          </div>
        </div>
      ) : (
        <div className="admin-share-grid">
          {filtered.map((s) => {
            const url = linkFor(s.slug);
            const isCopied = copiedSlug === s.slug;
            const shareText = shareTextFor(s);

            return (
              <article className="admin-share-card" key={s.slug}>
                <div className="admin-share-top">
                  <span className="admin-share-icon">
                    <i className={`fa-solid ${s.icon || getSubjectIcon(s.slug)}`} />
                  </span>
                  <div className="admin-share-title">
                    <strong>{s.name}</strong>
                    <code title={url}>{url}</code>
                  </div>
                </div>

                <div className="admin-share-actions">
                  <button
                    type="button"
                    onClick={() => handleCopy(s.slug, url)}
                    className="admin-btn"
                    title="Copy viral link to clipboard"
                  >
                    <i
                      className={`fas ${isCopied ? "fa-check" : "fa-copy"}`}
                    />
                    {isCopied ? "Copied!" : "Copy"}
                  </button>

                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-btn wa"
                    title="Share to WhatsApp"
                  >
                    <i className="fab fa-whatsapp" /> WhatsApp
                  </a>

                  <a
                    href={`https://t.me/share/url?url=${encodeURIComponent(
                      url
                    )}&text=${encodeURIComponent(shareText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-btn tg"
                    title="Share to Telegram"
                  >
                    <i className="fab fa-telegram" /> Telegram
                  </a>

                  <a
                    href={`/s/${s.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-btn ghost icon-only"
                    title="Open public subject page"
                    aria-label={`Open ${s.name} public page`}
                  >
                    <i className="fas fa-arrow-up-right-from-square" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default AdminShareLinks;
