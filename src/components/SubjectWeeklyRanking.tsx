"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { SubjectWeeklyRanking, SubjectWeeklyStanding } from "@/lib/types";
import { useLocalStorage } from "@/lib/use-local-storage";
import {
  SUBJECT_WEEKLY_WALLET_REWARDS_KOBO,
  formatNaira,
} from "@/lib/monetization-shared";
import { subjectNameFromSlug } from "@/lib/subject-label";

const DEFAULT_REWARDS = [...SUBJECT_WEEKLY_WALLET_REWARDS_KOBO];

function rankMedal(rank: number): string {
  if (rank === 1) return "🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return `#${rank}`;
}

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function isSameNickname(a: string, b: string): boolean {
  return (
    Boolean(a.trim() && b.trim()) &&
    a.trim().toLowerCase() === b.trim().toLowerCase()
  );
}

function SubjectWeeklyRow({
  row,
  isMe,
  compact = false,
}: {
  row: SubjectWeeklyStanding;
  isMe: boolean;
  compact?: boolean;
}) {
  const topClass = row.rank <= 3 ? `top-${row.rank}` : "";
  return (
    <div
      className={`subject-weekly-row ${topClass} ${
        row.rewardKobo > 0 ? "is-reward" : ""
      } ${isMe ? "lb-row-me" : ""} ${compact ? "is-compact" : ""}`}
    >
      <span className="subject-weekly-rank">{rankMedal(row.rank)}</span>
      <span className="subject-weekly-avatar" aria-hidden="true">
        {initialOf(row.nickname)}
      </span>
      <span className="subject-weekly-who">
        <span className="subject-weekly-name">
          {row.nickname}
          {isMe && <span className="me-badge">You</span>}
        </span>
        <span className="subject-weekly-sub">
          {subjectNameFromSlug(row.subject)} · {row.percent}% ·{" "}
          {formatDuration(row.time_taken)}
        </span>
      </span>
      <span className="subject-weekly-score">
        {row.score}
        <small>/{row.total}</small>
      </span>
      {row.rewardKobo > 0 ? (
        <span className="subject-weekly-reward">
          <i className="fas fa-wallet" aria-hidden="true" />{" "}
          {formatNaira(row.rewardKobo)}
        </span>
      ) : (
        <span className="subject-weekly-reward empty">—</span>
      )}
    </div>
  );
}

/**
 * Home-dashboard all-subject weekly card: top five subject-quiz scorers of
 * the week. Separate from the 4-subject mock weekly ranking card.
 */
export function SubjectWeeklyDashboard({
  initialTop,
  weekLabel,
  totalPlayers,
}: {
  initialTop: SubjectWeeklyStanding[];
  weekLabel: string;
  totalPlayers: number;
}) {
  const [nickname] = useLocalStorage("nickname");
  const [ranking, setRanking] = useState<SubjectWeeklyRanking | null>(null);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ limit: "5" });
    if (nickname.trim()) query.set("nickname", nickname.trim());
    void (async () => {
      try {
        const res = await fetch(`/api/weekly/subjects?${query.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && active) {
          setRanking((await res.json()) as SubjectWeeklyRanking);
        }
      } catch {
        /* keep the server-rendered top five */
      }
    })();
    return () => {
      active = false;
    };
  }, [nickname]);

  const top = ranking?.standings?.length
    ? ranking.standings.slice(0, 5)
    : initialTop;
  const me = ranking?.me ?? null;
  const label = ranking?.weekLabel ?? weekLabel;
  const total = ranking?.totalPlayers ?? totalPlayers;
  const rewards = ranking?.rewardsKobo?.length
    ? ranking.rewardsKobo
    : DEFAULT_REWARDS;
  const cleanNick = nickname.trim();

  return (
    <section className="weekly-dashboard subject-weekly-dashboard arena-dashboard">
      <div className="weekly-head">
        <div>
          <span className="arena-eyebrow">
            <i className="fas fa-book-open-reader" /> All-Subject Weekly Ranking
          </span>
          <h3 className="section-title">Top 5 This Week</h3>
          <p className="muted small">
            {label} · any subject quiz counts ·{" "}
            {formatNaira(rewards[0])} each for 1st–3rd +{" "}
            {formatNaira(rewards[3] ?? rewards[0])} each for 4th–5th
          </p>
        </div>
        <Link href="/weekly/subjects" className="weekly-head-link">
          Full board <i className="fas fa-arrow-right" />
        </Link>
      </div>

      {top.length > 0 ? (
        <div className="subject-weekly-list">
          {top.map((row) => (
            <SubjectWeeklyRow
              key={`${row.rank}-${row.nickname}`}
              row={row}
              compact
              isMe={
                Boolean(row.isMe) || isSameNickname(row.nickname, cleanNick)
              }
            />
          ))}
        </div>
      ) : (
        <p className="muted small weekly-empty">
          No subject quizzes completed this week yet. Take any subject quiz to
          claim #1 and start earning weekly rewards.
        </p>
      )}

      {cleanNick ? (
        me ? (
          <div className="weekly-me">
            <span>
              <small>Your rank</small>
              <strong>#{me.rank}</strong> of {total}
            </span>
            <span>
              <small>Best subject</small>
              <strong>{subjectNameFromSlug(me.subject)}</strong> ({me.percent}%)
            </span>
            {me.rewardKobo > 0 && (
              <span>
                <small>Weekly reward</small>
                <strong>{formatNaira(me.rewardKobo)}</strong>
              </span>
            )}
          </div>
        ) : (
          <div className="weekly-me weekly-me-empty">
            <span>
              <strong>{cleanNick}</strong>, you are not on this week&apos;s
              all-subject board yet.{" "}
              <Link href="/">Take any subject quiz</Link> to get ranked.
            </span>
          </div>
        )
      ) : (
        <p className="muted small weekly-hint">
          Set a nickname when you start a quiz to see your personal weekly rank
          here.
        </p>
      )}
    </section>
  );
}

/** Full all-subject weekly standings board used on /weekly/subjects. */
export function SubjectWeeklyBoard({
  initial,
}: {
  initial: SubjectWeeklyRanking;
}) {
  const [nickname] = useLocalStorage("nickname");
  const [ranking, setRanking] = useState<SubjectWeeklyRanking>(initial);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ limit: "100" });
    if (nickname.trim()) query.set("nickname", nickname.trim());
    void (async () => {
      try {
        const res = await fetch(`/api/weekly/subjects?${query.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && active) {
          setRanking((await res.json()) as SubjectWeeklyRanking);
        }
      } catch {
        /* keep server-rendered standings */
      }
    })();
    return () => {
      active = false;
    };
  }, [nickname]);

  const cleanNick = nickname.trim();
  const me = ranking.me;
  const rewards = ranking.rewardsKobo?.length
    ? ranking.rewardsKobo
    : DEFAULT_REWARDS;

  return (
    <div className="weekly-board subject-weekly-board">
      <div className="weekly-summary-cards">
        <div className="weekly-summary-card">
          <span className="weekly-summary-icon">
            <i className="fas fa-calendar-week" />
          </span>
          <span>
            <span className="muted small">This week</span>
            <strong>{ranking.weekLabel}</strong>
            <span className="muted small">
              {ranking.totalPlayers} participant
              {ranking.totalPlayers === 1 ? "" : "s"}
            </span>
          </span>
        </div>
        <div className="weekly-summary-card">
          <span className="weekly-summary-icon lime">
            <i className="fas fa-book-open-reader" />
          </span>
          <span>
            <span className="muted small">How it works</span>
            <strong>Best subject quiz this week</strong>
            <span className="muted small">
              Any subject counts · highest % ranks first · fastest time breaks
              ties
            </span>
          </span>
        </div>
      </div>

      <div className="weekly-reward-note">
        <i className="fas fa-wallet" aria-hidden="true" />
        <span>
          Top 5 each week receive{" "}
          <strong>
            {formatNaira(rewards[0])} each for 1st–3rd and{" "}
            {formatNaira(rewards[3] ?? rewards[0])} each for 4th–5th
          </strong>{" "}
          in their wallet — paid automatically once the week ends.
        </span>
        <Link href="/wallet">Open wallet →</Link>
      </div>

      {cleanNick && me && (
        <div className="weekly-me weekly-me-highlight">
          <span>
            <small>Your rank</small>
            <strong>#{me.rank}</strong> of {ranking.totalPlayers}
          </span>
          <span>
            <small>Best subject</small>
            <strong>{subjectNameFromSlug(me.subject)}</strong>
          </span>
          <span>
            <small>Score</small>
            <strong>
              {me.score}/{me.total}
            </strong>{" "}
            ({me.percent}%)
          </span>
          <span>
            <small>Weekly reward</small>
            <strong>
              {me.rewardKobo > 0 ? formatNaira(me.rewardKobo) : "—"}
            </strong>
          </span>
        </div>
      )}

      {cleanNick && !me && (
        <div className="weekly-me weekly-me-empty">
          <span>
            <strong>{cleanNick}</strong>, you have no subject quiz attempt this
            week yet. <Link href="/">Take any subject quiz</Link> to enter the
            ranking.
          </span>
        </div>
      )}

      {!cleanNick && (
        <p className="muted small weekly-hint">
          Set a nickname when you start a subject quiz to see your personal rank
          highlighted here.
        </p>
      )}

      <div className="arena-card-head">
        <span className="arena-section-label">Full Standings</span>
        <span className="muted small">
          {ranking.totalPlayers} player{ranking.totalPlayers === 1 ? "" : "s"}
        </span>
      </div>

      {ranking.standings.length === 0 ? (
        <p className="muted weekly-empty">
          No subject quizzes completed yet this week.{" "}
          <Link href="/">Be the first on the board!</Link>
        </p>
      ) : (
        <div className="subject-weekly-list is-full">
          {ranking.standings.map((row) => {
            const isMe =
              Boolean(row.isMe) || isSameNickname(row.nickname, cleanNick);
            return (
              <SubjectWeeklyRow
                key={`${row.rank}-${row.nickname}`}
                row={row}
                isMe={isMe}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
