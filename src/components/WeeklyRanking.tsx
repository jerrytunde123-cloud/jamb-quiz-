"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { WeeklyRanking, WeeklyStanding } from "@/lib/types";
import { useLocalStorage } from "@/lib/use-local-storage";
import {
  WEEKLY_WALLET_REWARDS_KOBO,
  formatNaira,
} from "@/lib/monetization-shared";

const DEFAULT_POINTS_TABLE = [30, 20, 10];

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
  return Boolean(a.trim() && b.trim()) && a.trim().toLowerCase() === b.trim().toLowerCase();
}

function PodiumCard({
  row,
  isMe,
}: {
  row: WeeklyStanding;
  isMe: boolean;
}) {
  return (
    <div
      className={`weekly-podium-card rank-${row.rank} ${isMe ? "is-me" : ""}`}
    >
      <div className="weekly-podium-avatar" aria-hidden="true">
        {initialOf(row.nickname)}
      </div>
      <div className="weekly-podium-medal" aria-hidden="true">
        {rankMedal(row.rank)}
      </div>
      <div className="weekly-podium-name" title={row.nickname}>
        {row.nickname}
        {isMe && <span className="me-badge">You</span>}
      </div>
      <div className="weekly-podium-score">
        {row.score}
        <span>/{row.total}</span>
      </div>
      <div className="weekly-podium-pct">{row.percent}% accuracy</div>
      <div className="weekly-podium-points">+{row.points} pts</div>
      {row.rank <= WEEKLY_WALLET_REWARDS_KOBO.length ? (
        <div className="weekly-podium-wallet">
          <i className="fas fa-wallet" />{" "}
          {formatNaira(WEEKLY_WALLET_REWARDS_KOBO[row.rank - 1])} weekly
          reward
        </div>
      ) : null}
    </div>
  );
}

/**
 * Home-dashboard weekly ranking card: the top three mock scorers of the week
 * are visible to every visitor, along with the current user's own rank.
 */
export function WeeklyDashboard({
  initialTop,
  weekLabel,
  totalPlayers,
}: {
  initialTop: WeeklyStanding[];
  weekLabel: string;
  totalPlayers: number;
}) {
  const [nickname] = useLocalStorage("nickname");
  const [ranking, setRanking] = useState<WeeklyRanking | null>(null);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ limit: "3" });
    if (nickname.trim()) query.set("nickname", nickname.trim());
    void (async () => {
      try {
        const res = await fetch(`/api/weekly?${query.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && active) {
          setRanking((await res.json()) as WeeklyRanking);
        }
      } catch {
        /* keep the server-rendered top three */
      }
    })();
    return () => {
      active = false;
    };
  }, [nickname]);

  const top = ranking?.standings?.length
    ? ranking.standings.slice(0, 3)
    : initialTop;
  const me = ranking?.me ?? null;
  const label = ranking?.weekLabel ?? weekLabel;
  const total = ranking?.totalPlayers ?? totalPlayers;
  const pointsTable = ranking?.pointsTable ?? DEFAULT_POINTS_TABLE;
  const cleanNick = nickname.trim();

  return (
    <section className="weekly-dashboard arena-dashboard">
      <div className="weekly-head">
        <div>
          <span className="arena-eyebrow">
            <i className="fas fa-ranking-star" /> Weekly Mock Ranking
          </span>
          <h3 className="section-title">This Week&apos;s Top 3</h3>
          <p className="muted small">
            {label} · Top 3 earn {pointsTable.join(" / ")} points + ₦300 /
            ₦200 / ₦100 wallet rewards
          </p>
        </div>
        <Link href="/weekly" className="weekly-head-link">
          Full board <i className="fas fa-arrow-right" />
        </Link>
      </div>

      {top.length > 0 ? (
        <div className="weekly-podium">
          {top.map((row) => (
            <PodiumCard
              key={`${row.rank}-${row.nickname}`}
              row={row}
              isMe={
                Boolean(row.isMe) ||
                isSameNickname(row.nickname, cleanNick)
              }
            />
          ))}
        </div>
      ) : (
        <p className="muted small weekly-empty">
          No mock exams completed this week yet. Take the 4-subject mock exam to
          claim #1 and start earning weekly points.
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
              <small>Best mock</small>
              <strong>
                {me.score}/{me.total}
              </strong>{" "}
              ({me.percent}%)
            </span>
            <span>
              <small>Points this week</small>
              <strong>+{me.points}</strong>
            </span>
          </div>
        ) : (
          <div className="weekly-me weekly-me-empty">
            <span>
              <strong>{cleanNick}</strong>, you are not on this week&apos;s
              board yet. <Link href="/mock">Take a mock exam</Link> to get
              ranked.
            </span>
          </div>
        )
      ) : (
        <p className="muted small weekly-hint">
          Set a nickname when you start a quiz or mock to see your personal
          weekly rank here.
        </p>
      )}
    </section>
  );
}

/** Full weekly standings board used on /weekly. */
export function WeeklyBoard({ initial }: { initial: WeeklyRanking }) {
  const [nickname] = useLocalStorage("nickname");
  const [ranking, setRanking] = useState<WeeklyRanking>(initial);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ limit: "100" });
    if (nickname.trim()) query.set("nickname", nickname.trim());
    void (async () => {
      try {
        const res = await fetch(`/api/weekly?${query.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && active) {
          setRanking((await res.json()) as WeeklyRanking);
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
  const pointsTable = ranking.pointsTable?.length
    ? ranking.pointsTable
    : DEFAULT_POINTS_TABLE;

  return (
    <div className="weekly-board">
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
            <i className="fas fa-award" />
          </span>
          <span>
            <span className="muted small">Weekly points</span>
            <strong>
              {pointsTable.map((pts, i) => (
                <span key={i}>
                  {i > 0 ? " · " : ""}
                  {rankMedal(i + 1)} {pts}
                </span>
              ))}
            </strong>
            <span className="muted small">
              Best mock of the week · fastest time breaks ties
            </span>
          </span>
        </div>
      </div>

      <div className="weekly-reward-note">
        <i className="fas fa-wallet" aria-hidden="true" />
        <span>
          Top 3 each week also receive{" "}
          <strong>₦300 / ₦200 / ₦100</strong> in their wallet — paid
          automatically once the week ends.
        </span>
        <Link href="/wallet">Open wallet →</Link>
      </div>

      {ranking.standings.length > 0 && (
        <div className="weekly-podium weekly-podium-full">
          {ranking.standings.slice(0, 3).map((row) => (
            <PodiumCard
              key={`podium-${row.rank}-${row.nickname}`}
              row={row}
              isMe={
                Boolean(row.isMe) || isSameNickname(row.nickname, cleanNick)
              }
            />
          ))}
        </div>
      )}

      {cleanNick && me && (
        <div className="weekly-me weekly-me-highlight">
          <span>
            <small>Your rank</small>
            <strong>#{me.rank}</strong> of {ranking.totalPlayers}
          </span>
          <span>
            <small>Best mock</small>
            <strong>
              {me.score}/{me.total}
            </strong>{" "}
            ({me.percent}%)
          </span>
          <span>
            <small>This week</small>
            <strong>+{me.points} pts</strong>
          </span>
          <span>
            <small>Total points</small>
            <strong>{me.totalPoints}</strong>
          </span>
        </div>
      )}

      {cleanNick && !me && (
        <div className="weekly-me weekly-me-empty">
          <span>
            <strong>{cleanNick}</strong>, you have no mock attempt this week
            yet. <Link href="/mock">Take a mock exam</Link> to enter the
            ranking.
          </span>
        </div>
      )}

      {!cleanNick && (
        <p className="muted small weekly-hint">
          Set a nickname when you start a quiz or mock to see your personal
          rank highlighted here.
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
          No mock exams completed yet this week.{" "}
          <Link href="/mock">Be the first on the board!</Link>
        </p>
      ) : (
        <div className="weekly-list">
          {ranking.standings.map((row) => {
            const isMe =
              Boolean(row.isMe) || isSameNickname(row.nickname, cleanNick);
            return (
              <div
                className={`weekly-row ${
                  row.rank <= 3 ? `top-${row.rank}` : ""
                } ${isMe ? "lb-row-me" : ""}`}
                key={`${row.rank}-${row.nickname}`}
              >
                <div className="weekly-row-main">
                  <span className="weekly-row-rank">{rankMedal(row.rank)}</span>
                  <span className="weekly-row-avatar" aria-hidden="true">
                    {initialOf(row.nickname)}
                  </span>
                  <span className="weekly-row-name">
                    {row.nickname}
                    {isMe && <span className="me-badge">You</span>}
                  </span>
                  <span className="weekly-row-score">
                    {row.score}
                    <small>/{row.total}</small>
                  </span>
                </div>
                <div className="weekly-row-meta">
                  <span>{row.percent}%</span>
                  <span>{formatDuration(row.time_taken)}</span>
                  {row.points > 0 && (
                    <span className="weekly-points-badge">
                      +{row.points} pts
                    </span>
                  )}
                  <span>{row.totalPoints} total pts</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
