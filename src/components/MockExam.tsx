"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type {
  MockQuizPayload,
  MockSection,
  MockSubmitResult,
  PublicPassage,
  PublicQuestion,
  WeeklyRanking,
} from "@/lib/types";
import { getSubjectIcon } from "@/lib/subjects";
import { useLocalStorage } from "@/lib/use-local-storage";
import {
  playSelectSound,
  playTickSound,
  playCelebrationSound,
  playFinishSound,
  isSoundEnabled,
  setSoundEnabled,
} from "@/lib/sounds";
import { fireConfetti } from "@/lib/confetti";
import { getHypeResult } from "@/lib/hype";
import { recordPracticeDay, getStreakInfo } from "@/lib/streak";
import { whatsappShareHref } from "@/lib/whatsapp";
import { trackShare } from "@/lib/client-tracking";
import {
  MOCK_GATE_SLUG,
  saveGateSubject,
  loadGateSubject,
  clearGateSubject,
  saveMockGateExtras,
  loadMockGateExtras,
  clearMockGateExtras,
  clearChannelStates,
} from "@/lib/gate-storage";
import { RichText } from "./RichText";
import { Passage } from "./Passage";
import { WhatsAppGate } from "./WhatsAppGate";
import { Paywall } from "./Paywall";
import { useAccount } from "./AccountProvider";
import { SponsorBanner } from "./SponsorBanner";

const LETTERS = ["A", "B", "C", "D", "E", "F"];
const MOCK_SUBJECT_COUNT = 4;
const DEFAULT_PER_SUBJECT_SECONDS = 5 * 60;
const DEFAULT_TOTAL_SECONDS = 20 * 60;

export interface MockSubjectRow {
  slug: string;
  name: string;
  count: number;
  compulsory?: boolean;
  icon?: string;
}

type Phase = "select" | "loading" | "quiz" | "submitting" | "done" | "error";

function isCompulsorySubject(subject: MockSubjectRow): boolean {
  return (
    Boolean(subject.compulsory) ||
    subject.slug === "use-of-english" ||
    subject.slug === "english-language"
  );
}

function readStoredNickname(): string {
  try {
    if (typeof window === "undefined") return "";
    return (
      localStorage.getItem("nickname") ||
      localStorage.getItem("jamb-quiz-nickname") ||
      ""
    ).trim();
  } catch {
    return "";
  }
}

function clockLabel(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function MockExam({ subjects }: { subjects: MockSubjectRow[] }) {
  const compulsorySubject =
    subjects.find((s) => s.slug === "use-of-english") ??
    subjects.find(isCompulsorySubject) ??
    null;
  const optionalSubjects = useMemo(
    () =>
      subjects.filter((s) => s.slug !== compulsorySubject?.slug),
    [subjects, compulsorySubject?.slug]
  );

  const { refresh: refreshAccount } = useAccount();
  const [phase, setPhase] = useState<Phase>("select");
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const [gateOpen, setGateOpen] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [quizId, setQuizId] = useState<string | null>(null);
  const [sections, setSections] = useState<MockSection[]>([]);
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [passages, setPassages] = useState<Record<string, PublicPassage>>({});
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [sectionIndex, setSectionIndex] = useState(0);
  const [index, setIndex] = useState(0);
  const [remainingSubject, setRemainingSubject] = useState(
    DEFAULT_PER_SUBJECT_SECONDS
  );
  const [remainingTotal, setRemainingTotal] = useState(DEFAULT_TOTAL_SECONDS);
  const [startedAt, setStartedAt] = useState(0);

  const [result, setResult] = useState<MockSubmitResult | null>(null);
  const [resultTab, setResultTab] = useState<"review" | "weekly">("review");
  const [bestInfo, setBestInfo] = useState<{ isNew: boolean; prev: number } | null>(
    null
  );
  const [animatedScore, setAnimatedScore] = useState(0);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [streakCount, setStreakCount] = useState(() => getStreakInfo().streak);

  const submitted = useRef(false);
  const answersRef = useRef<Record<string, number>>({});
  const sectionsRef = useRef<MockSection[]>([]);
  const sectionIndexRef = useRef(0);
  const totalDeadlineRef = useRef(0);
  const subjectDeadlineRef = useRef(0);
  const perSubjectSecondsRef = useRef(DEFAULT_PER_SUBJECT_SECONDS);
  const lastTickRef = useRef(0);
  const gateRestoredRef = useRef(false);

  const orderedSlugs = useMemo(
    () =>
      compulsorySubject
        ? [compulsorySubject.slug, ...selectedExtras]
        : selectedExtras,
    [compulsorySubject, selectedExtras]
  );

  function toggleSubject(slug: string) {
    setSelectedExtras((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= 3) return prev;
      return [...prev, slug];
    });
  }

  function clearMockGateState() {
    clearGateSubject();
    clearMockGateExtras();
    clearChannelStates();
  }

  function openMockGate() {
    if (orderedSlugs.length !== MOCK_SUBJECT_COUNT) return;
    // Always show the gate so visitors can revisit the channels, check their
    // join status and share, even when today's gate is already unlocked.
    saveGateSubject(MOCK_GATE_SLUG);
    saveMockGateExtras(selectedExtras);
    setGateOpen(true);
  }

  // Restore the unlock gate after a full reload/navigation from a channel
  // link. Channel progress is restored separately by useWhatsAppChannels.
  useEffect(() => {
    if (gateRestoredRef.current) return;
    if (!compulsorySubject) return;
    gateRestoredRef.current = true;

    if (loadGateSubject() !== MOCK_GATE_SLUG) return;
    const available = new Set(optionalSubjects.map((s) => s.slug));
    const restored = loadMockGateExtras()
      .filter((slug) => available.has(slug))
      .slice(0, MOCK_SUBJECT_COUNT - 1);

    if (restored.length !== MOCK_SUBJECT_COUNT - 1) {
      clearMockGateState();
      return;
    }
    const timeout = setTimeout(() => {
      setSelectedExtras(restored);
      setGateOpen(true);
    }, 0);
    return () => clearTimeout(timeout);
  }, [compulsorySubject, optionalSubjects]);

  const startMock = useCallback(async () => {
    if (orderedSlugs.length !== MOCK_SUBJECT_COUNT) return;
    clearGateSubject();
    clearMockGateExtras();
    submitted.current = false;
    setPhase("loading");
    setError(null);
    setResult(null);
    setResultTab("review");
    setBestInfo(null);
    setAnimatedScore(0);
    try {
      const res = await fetch("/api/mock/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subjects: orderedSlugs,
          tzOffset: new Date().getTimezoneOffset(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 402 || data?.code === "PAYMENT_REQUIRED") {
          setPhase("select");
          setPaywallOpen(true);
          void refreshAccount();
          return;
        }
        throw new Error(data?.error ?? "Could not start the mock exam.");
      }
      const payload = data as MockQuizPayload;
      const payloadSections = payload.sections ?? [];
      const total = payload.duration ?? DEFAULT_TOTAL_SECONDS;
      const per = payload.perSubjectDuration ?? DEFAULT_PER_SUBJECT_SECONDS;

      setQuizId(payload.quizId);
      setSections(payloadSections);
      sectionsRef.current = payloadSections;
      setQuestions(payload.questions ?? []);
      setPassages(payload.passages ?? {});
      setAnswers({});
      answersRef.current = {};
      setIndex(0);
      setSectionIndex(0);
      sectionIndexRef.current = 0;
      setRemainingSubject(per);
      setRemainingTotal(total);
      perSubjectSecondsRef.current = per;
      setStartedAt(Date.now());
      totalDeadlineRef.current = Date.now() + total * 1000;
      subjectDeadlineRef.current = Date.now() + per * 1000;
      lastTickRef.current = 0;
      setPhase("quiz");
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the mock exam.");
      setPhase("error");
    }
  }, [orderedSlugs, refreshAccount]);

  const submit = useCallback(
    async (answersToSend: Record<string, number>) => {
      if (!quizId || submitted.current) return;
      submitted.current = true;
      setPhase("submitting");
      try {
        const finalNick = readStoredNickname() || "Anonymous";
        const res = await fetch("/api/mock/submit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            quizId,
            answers: answersToSend,
            nickname: finalNick,
            timeTaken: Math.max(
              0,
              Math.min(
                Math.round((Date.now() - startedAt) / 1000),
                DEFAULT_TOTAL_SECONDS
              )
            ),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data?.error && /already been submitted/i.test(data.error) && result) {
            setPhase("done");
            return;
          }
          throw new Error(
            data?.error ??
              "Could not submit your mock exam. Please check your connection."
          );
        }
        if (
          data &&
          typeof data.score === "number" &&
          typeof data.total === "number" &&
          data.total > 0
        ) {
          const newStreak = recordPracticeDay();
          setStreakCount(newStreak);

          const pct = Math.round((data.score / data.total) * 100);
          try {
            const prevBest = Number(localStorage.getItem("best_mock") || 0);
            if (pct > prevBest) {
              setBestInfo({ isNew: true, prev: prevBest });
              localStorage.setItem("best_mock", String(pct));
            } else {
              setBestInfo({ isNew: false, prev: prevBest });
            }
          } catch {
            /* ignore storage errors */
          }

          if (pct >= 60) {
            fireConfetti();
            playCelebrationSound();
          } else {
            playFinishSound();
          }
        }
        setResult(data as MockSubmitResult);
        setPhase("done");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not submit your mock exam.");
        setPhase("error");
        submitted.current = false;
      }
    },
    [quizId, startedAt, result]
  );

  const advanceSection = useCallback(
    (manual: boolean) => {
      const list = sectionsRef.current;
      const currentIdx = sectionIndexRef.current;
      const currentSection = list[currentIdx];
      if (!currentSection) return;

      if (manual && typeof window !== "undefined") {
        const unanswered = currentSection.questionIds.filter(
          (id) => answersRef.current[id] === undefined
        ).length;
        if (unanswered > 0) {
          const ok = window.confirm(
            `You have ${unanswered} unanswered question${
              unanswered === 1 ? "" : "s"
            } in ${currentSection.name}. Move on anyway?`
          );
          if (!ok) return;
        }
      }

      const nextIdx = currentIdx + 1;
      if (nextIdx >= list.length) {
        void submit(answersRef.current);
        return;
      }

      sectionIndexRef.current = nextIdx;
      setSectionIndex(nextIdx);
      const startOffset = list
        .slice(0, nextIdx)
        .reduce((acc, s) => acc + s.questionIds.length, 0);
      setIndex(startOffset);
      const per = perSubjectSecondsRef.current;
      subjectDeadlineRef.current = Date.now() + per * 1000;
      setRemainingSubject(per);
      lastTickRef.current = 0;
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [submit]
  );

  // Hide the bottom tab bar during an active exam so the sticky quiz controls
  // have the full bottom edge of an Android screen.
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.classList.toggle("arena-quiz-active", phase === "quiz");
    return () => document.body.classList.remove("arena-quiz-active");
  }, [phase]);

  // Wall-clock countdown: 20 minutes overall, 5 minutes per subject.
  useEffect(() => {
    if (phase !== "quiz") return;
    let stopped = false;
    const tick = () => {
      if (stopped) return;
      const now = Date.now();
      const totalLeft = Math.max(
        0,
        Math.ceil((totalDeadlineRef.current - now) / 1000)
      );
      const subjectLeft = Math.max(
        0,
        Math.ceil((subjectDeadlineRef.current - now) / 1000)
      );
      setRemainingTotal(totalLeft);
      setRemainingSubject(subjectLeft);

      if (totalLeft <= 0) {
        stopped = true;
        void submit(answersRef.current);
        return;
      }
      if (subjectLeft <= 0) {
        const list = sectionsRef.current;
        if (sectionIndexRef.current >= list.length - 1) {
          stopped = true;
          void submit(answersRef.current);
          return;
        }
        advanceSection(false);
        return;
      }
      if (subjectLeft <= 10 && subjectLeft !== lastTickRef.current) {
        lastTickRef.current = subjectLeft;
        playTickSound();
      }
    };
    const id = window.setInterval(tick, 500);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [phase, submit, advanceSection]);

  // Keyboard shortcuts: 1-6 select an option, arrows move inside the subject.
  useEffect(() => {
    if (phase !== "quiz") return;
    const currentQuestion = questions[index];
    const section = sections[sectionIndex];
    if (!currentQuestion || !section) return;
    const startOffset = sections
      .slice(0, sectionIndex)
      .reduce((acc, s) => acc + s.questionIds.length, 0);
    const endOffset = startOffset + section.questionIds.length - 1;

    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!currentQuestion) return;
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= currentQuestion.options.length) {
        e.preventDefault();
        playSelectSound();
        setAnswers((prev) => {
          const next = { ...prev, [currentQuestion.id]: num - 1 };
          answersRef.current = next;
          return next;
        });
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setIndex((i) => Math.max(startOffset, i - 1));
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault();
        if (index < endOffset) {
          setIndex((i) => Math.min(endOffset, i + 1));
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, index, sectionIndex, questions, sections]);

  // Animated score counter on the result screen.
  useEffect(() => {
    if (phase !== "done" || !result || result.score <= 0) return;
    let count = 0;
    const target = result.score;
    const interval = Math.max(30, Math.floor(650 / target));
    const timer = setInterval(() => {
      count++;
      setAnimatedScore(count);
      if (count >= target) clearInterval(timer);
    }, interval);
    return () => clearInterval(timer);
  }, [phase, result]);

  const sectionStart = useMemo(
    () =>
      sections
        .slice(0, sectionIndex)
        .reduce((acc, s) => acc + s.questionIds.length, 0),
    [sections, sectionIndex]
  );
  const currentSection = sections[sectionIndex];
  const current = questions[index];
  const sectionQuestionIndex = index - sectionStart;
  const answeredCount = Object.keys(answers).length;
  const isLastSection = sectionIndex >= sections.length - 1;
  const isLastQuestionInSection = currentSection
    ? sectionQuestionIndex >= currentSection.questionIds.length - 1
    : true;

  const questionMap = useMemo(
    () => new Map(questions.map((q) => [q.id, q])),
    [questions]
  );

  const subjectTimeLabel = useMemo(() => clockLabel(remainingSubject), [remainingSubject]);
  const totalTimeLabel = useMemo(() => clockLabel(remainingTotal), [remainingTotal]);

  function choose(optionIndex: number) {
    if (!current) return;
    playSelectSound();
    setAnswers((prev) => {
      const next = { ...prev, [current.id]: optionIndex };
      answersRef.current = next;
      return next;
    });
  }

  /* ----------------------------- Selection ----------------------------- */
  if (phase === "select") {
    const remainingToPick = 3 - selectedExtras.length;
    const canStart = Boolean(compulsorySubject) && remainingToPick === 0;
    return (
      <>
        {gateOpen && (
          <WhatsAppGate
            isOpen={gateOpen}
            subjectName="JAMB Mock Exam"
            subjectSlug="mock"
            onClose={() => {
              clearMockGateState();
              setGateOpen(false);
            }}
            onUnlocked={() => {
              clearMockGateState();
              setGateOpen(false);
              void startMock();
            }}
          />
        )}

        <Paywall
          isOpen={paywallOpen}
          onClose={() => setPaywallOpen(false)}
          onUnlocked={() => {
            setPaywallOpen(false);
            void startMock();
          }}
        />

        <section className="mock-select arena-screen">
          <div className="arena-hero">
            <span className="arena-eyebrow">
              <i className="fas fa-clipboard-check" /> JAMB Mock Mode
            </span>
            <h1>4-Subject Mock Exam</h1>
            <p>
              15 questions and 5 minutes per subject. Use of English is
              compulsory — pick any 3 more subjects to build your CBT.
            </p>
            <div className="arena-stat-grid">
              <div className="arena-stat">
                <strong>4</strong>
                <span>Subjects</span>
              </div>
              <div className="arena-stat">
                <strong>60</strong>
                <span>Questions</span>
              </div>
              <div className="arena-stat">
                <strong>20</strong>
                <span>Minutes</span>
              </div>
            </div>
          </div>

          {!compulsorySubject ? (
            <div className="arena-state-card">
              <div className="arena-state-icon">
                <i className="fas fa-triangle-exclamation" />
              </div>
              <h3>Subject catalogue unavailable</h3>
              <p className="muted small">
                Please refresh the page or try again shortly.
              </p>
            </div>
          ) : (
            <>
              <div className="mock-compulsory-card">
                <span className="mock-chip-icon">
                  <i
                    className={`fa-solid ${
                      compulsorySubject.icon ||
                      getSubjectIcon(compulsorySubject.slug)
                    }`}
                  />
                </span>
                <div className="mock-compulsory-copy">
                  <span className="arena-step-label">Subject 1 · Locked in</span>
                  <h4>
                    {compulsorySubject.name}{" "}
                    <span className="pill-compulsory">Compulsory</span>
                  </h4>
                  <p className="muted small">
                    15 questions · 5 minutes · included in every mock exam
                  </p>
                </div>
                <span className="mock-lock" aria-label="Compulsory subject">
                  <i className="fas fa-lock" />
                </span>
              </div>

              <div className="section-head-row mock-pick-head">
                <div>
                  <span className="arena-step-label">Subjects 2–4</span>
                  <h3 className="section-title">
                    Pick 3 more subjects{" "}
                    <span className="arena-count-pill">
                      {selectedExtras.length}/3
                    </span>
                  </h3>
                </div>
                <span className="muted small">5 minutes each</span>
              </div>

              <div className="mock-subject-grid">
                {optionalSubjects.map((s) => {
                  const selected = selectedExtras.includes(s.slug);
                  const order = selectedExtras.indexOf(s.slug) + 2;
                  const full = selectedExtras.length >= 3 && !selected;
                  return (
                    <button
                      key={s.slug}
                      type="button"
                      className={`mock-subject-chip ${selected ? "selected" : ""}`}
                      disabled={full}
                      aria-pressed={selected}
                      onClick={() => toggleSubject(s.slug)}
                    >
                      <span className="mock-chip-icon">
                        <i
                          className={`fa-solid ${
                            s.icon || getSubjectIcon(s.slug)
                          }`}
                        />
                      </span>
                      <span className="mock-chip-name">{s.name}</span>
                      {selected && (
                        <span className="mock-chip-order" title="Subject order">
                          {order}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mock-start-row">
                <div className="mock-start-copy">
                  <strong>
                    {canStart
                      ? "Your mock is ready"
                      : `Choose ${remainingToPick} more subject${
                          remainingToPick === 1 ? "" : "s"
                        }`}
                  </strong>
                  <span className="muted small">
                    {canStart
                      ? "60 questions · 4 subjects · 20 minutes total"
                      : "Use of English is already included as subject 1."}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-primary mock-start-btn"
                  disabled={!canStart}
                  onClick={openMockGate}
                >
                  <i className="fas fa-play" /> Start Mock Exam
                </button>
              </div>
              <p className="muted small mock-select-note">
                Top 3 scorers each week earn 30 / 20 / 10 points plus ₦300 /
                ₦200 / ₦100 wallet rewards, and appear on everyone&apos;s
                dashboard.{" "}
                <Link href="/weekly">View this week&apos;s ranking →</Link>
              </p>
            </>
          )}
        </section>
      </>
    );
  }

  /* ------------------------------ Loading ------------------------------ */
  if (phase === "loading") {
    return (
      <section className="quiz-start arena-screen" aria-busy="true" aria-live="polite">
        <div className="arena-state-card">
          <div className="arena-loader">
            <i className="fas fa-bolt" />
          </div>
          <h3>Building your mock exam…</h3>
          <p className="muted small">
            Preparing 4 subjects · 60 questions
          </p>
          <div className="arena-skeleton">
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line short" />
          </div>
        </div>
      </section>
    );
  }

  /* ------------------------------- Error ------------------------------- */
  if (phase === "error") {
    const canRetrySubmit = Boolean(quizId && questions.length > 0);
    return (
      <section className="quiz-start arena-screen">
        <div className="arena-state-card">
          <div className="arena-state-icon danger">
            <i className="fas fa-triangle-exclamation" />
          </div>
          <h3>Something went wrong</h3>
          <p className="error-text">{error}</p>
          <div className="actions-row arena-actions">
            <button
              className="btn-primary"
              onClick={() => {
                if (canRetrySubmit) {
                  submitted.current = false;
                  void submit(answersRef.current);
                } else {
                  void startMock();
                }
              }}
            >
              {canRetrySubmit ? "Retry submit" : "Try again"}
            </button>
            <button
              className="btn-secondary"
              onClick={() => {
                submitted.current = false;
                setPhase("select");
                setQuizId(null);
                setQuestions([]);
                setSections([]);
                sectionsRef.current = [];
              }}
            >
              Back to subject selection
            </button>
          </div>
        </div>
      </section>
    );
  }

  /* ------------------------------ Submitting ------------------------------ */
  if (phase === "submitting") {
    return (
      <section className="quiz-start arena-screen" aria-live="polite">
        <div className="arena-state-card">
          <div className="arena-loader">
            <i className="fas fa-circle-notch fa-spin" />
          </div>
          <h3>Grading your mock exam…</h3>
          <p className="muted small">
            Calculating your total score and this week&apos;s ranking…
          </p>
        </div>
      </section>
    );
  }

  /* -------------------------------- Done -------------------------------- */
  if (phase === "done" && result) {
    const pct = result.total
      ? Math.round((result.score / result.total) * 100)
      : 0;
    const hype = getHypeResult(result.score, result.total, result.timeTaken);
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const shareUrl = `${origin}/mock`;
    const shareText = `${hype.emoji} I scored ${result.score}/${result.total} (${pct}%) in the 4-subject JAMB Mock Exam on UTME LAB! Can you beat me? 🔥\n\nTake the mock here 👉 ${shareUrl}`;

    return (
      <section className="quiz-result arena-screen arena-result">
        <div className="hype-card arena-result-hero" style={{ borderColor: hype.color }}>
          <div
            className="hype-badge"
            style={{ background: hype.color, color: "#000" }}
          >
            {hype.emoji} {hype.badge}
          </div>
          <div className="hype-tagline">{hype.tagline}</div>
          <p className="result-score" style={{ margin: "10px 0 6px" }}>
            <span className="score-count-up">{animatedScore}</span>/
            {result.total}
          </p>
          <p className="muted small">
            {pct}% · 4-subject JAMB Mock · {formatDuration(result.timeTaken)}
          </p>
          <p className="hype-quote">&ldquo;{hype.quote}&rdquo;</p>

          <div
            style={{
              display: "flex",
              gap: 6,
              justifyContent: "center",
              flexWrap: "wrap",
              marginTop: 8,
            }}
          >
            {streakCount > 0 && (
              <span
                className="speed-badge"
                style={{ borderColor: "#ff6b35", color: "#ff6b35" }}
              >
                🔥 {streakCount}-Day Streak
              </span>
            )}
            {bestInfo?.isNew && (
              <span
                className="speed-badge"
                style={{
                  borderColor: "var(--success)",
                  color: "var(--success)",
                }}
              >
                🏆 New Mock Best!
              </span>
            )}
          </div>
        </div>

        <div className="mock-rank-banner arena-rank-card">
          <div className="mock-rank-summary">
            <span className="muted small">This week&apos;s ranking</span>
            <strong className="mock-rank-value">
              {result.weeklyRank ? `#${result.weeklyRank}` : "—"}
            </strong>
            <span className="muted small">
              {result.weeklyRank
                ? `of ${result.weeklyPlayers} mock-taker${
                    result.weeklyPlayers === 1 ? "" : "s"
                  }`
                : "Ranking unavailable right now"}
            </span>
          </div>
          <div className="mock-points">
            {result.weeklyPoints > 0 ? (
              <>
                🎉 <strong>+{result.weeklyPoints} points</strong> earned this
                week! Top 3 also receive ₦300 / ₦200 / ₦100 in their wallet
                when the week ends.
              </>
            ) : (
              <>
                Top 3 this week earn 30 / 20 / 10 points plus ₦300 / ₦200 / ₦100
                wallet rewards.{" "}
                <Link href="/weekly">See weekly ranking →</Link>
              </>
            )}
          </div>
        </div>

        <div className="arena-card-head">
          <span className="arena-section-label">Subject breakdown</span>
          <span className="muted small">Out of 15 each</span>
        </div>
        <div className="mock-breakdown">
          {result.breakdown.map((s) => {
            const sPct = s.total
              ? Math.round((s.score / s.total) * 100)
              : 0;
            return (
              <div className="mock-breakdown-row" key={s.slug}>
                <div className="mock-breakdown-head">
                  <span>{s.name}</span>
                  <span className="lb-score">
                    {s.score}/{s.total}{" "}
                    <span className="muted small">({sPct}%)</span>
                  </span>
                </div>
                <div className="progress-bar" style={{ marginBottom: 0 }}>
                  <div
                    className="progress-fill"
                    style={{ width: `${sPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="share-score-box arena-share-box">
          <p className="share-score-lead">
            <i className="fas fa-share-nodes" /> Challenge your study group
            &amp; friends
          </p>
          <div
            style={{
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
              justifyContent: "center",
            }}
          >
            <a
              className="btn-wa"
              href={whatsappShareHref(shareText)}
              onClick={() =>
                trackShare({
                  platform: "whatsapp",
                  subject: "jamb-mock",
                  kind: "mock-result",
                  message: shareText,
                })
              }
              rel="noopener noreferrer"
              suppressHydrationWarning
              style={{ margin: 0, flex: "1 1 200px", maxWidth: 260 }}
            >
              <i className="fab fa-whatsapp" /> Share on WhatsApp
            </a>
            <a
              className="btn-wa"
              href={`https://t.me/share/url?url=${encodeURIComponent(
                shareUrl
              )}&text=${encodeURIComponent(shareText)}`}
              onClick={() =>
                trackShare({
                  platform: "telegram",
                  subject: "jamb-mock",
                  kind: "mock-result",
                  message: shareText,
                })
              }
              target="_blank"
              rel="noopener noreferrer"
              style={{
                margin: 0,
                background: "#229ed9",
                color: "#fff",
                borderColor: "transparent",
                flex: "1 1 200px",
                maxWidth: 260,
              }}
            >
              <i className="fab fa-telegram" /> Share on Telegram
            </a>
          </div>
        </div>

        <SponsorBanner />

        <div className="tabs-mini arena-segmented" role="tablist" aria-label="Mock result views">
          <button
            className={resultTab === "review" ? "active" : ""}
            type="button"
            role="tab"
            aria-selected={resultTab === "review"}
            onClick={() => setResultTab("review")}
          >
            Review Answers
          </button>
          <button
            className={resultTab === "weekly" ? "active" : ""}
            type="button"
            role="tab"
            aria-selected={resultTab === "weekly"}
            onClick={() => setResultTab("weekly")}
          >
            <i className="fas fa-trophy" /> Weekly Ranking
          </button>
        </div>

        {resultTab === "review" && (
          <div className="review-list mock-review-list">
            {sections.map((section) => {
              const sectionBreakdown = result.breakdown.find(
                (b) => b.slug === section.slug
              );
              return (
                <div key={section.slug} className="mock-review-section">
                  <h4 className="mock-review-title">
                    <i
                      className={`fa-solid ${
                        section.icon || getSubjectIcon(section.slug)
                      }`}
                    />{" "}
                    {section.name}
                    {sectionBreakdown
                      ? ` — ${sectionBreakdown.score}/${sectionBreakdown.total}`
                      : ""}
                  </h4>
                  {section.questionIds.map((qid, qi) => {
                    const q = questionMap.get(qid);
                    if (!q) return null;
                    const correct = result.answers[qid];
                    const picked = result.chosen[qid];
                    const isRight = picked === correct;
                    return (
                      <div
                        key={qid}
                        className={`review-item ${
                          isRight ? "correct" : "wrong"
                        }`}
                      >
                        {q.passageId && passages[q.passageId] && (
                          <Passage passage={passages[q.passageId]} />
                        )}
                        <p className="review-q">
                          <strong>{qi + 1}.</strong>{" "}
                          <RichText text={q.question} marks={q.inline} />
                        </p>
                        <ul className="review-options">
                          {q.options.map((opt, oi) => {
                            const state =
                              oi === correct
                                ? " correct"
                                : oi === picked
                                ? " wrong"
                                : "";
                            return (
                              <li
                                key={oi}
                                className={`review-option${state}`}
                              >
                                <span className="letter">{LETTERS[oi]}</span>{" "}
                                <RichText
                                  text={opt}
                                  marks={q.optionInline[oi]}
                                />
                                {oi === correct && (
                                  <span className="tag ok">correct</span>
                                )}
                                {oi === picked && oi !== correct && (
                                  <span className="tag no">your answer</span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}

        {resultTab === "weekly" && <MockWeeklyBoard />}

        <div className="actions-row arena-actions">
          <button
            className="btn-primary"
            onClick={() => {
              submitted.current = false;
              void startMock();
            }}
          >
            <i className="fas fa-rotate-right" /> Retake these 4 subjects
          </button>
          <button
            className="btn-secondary"
            onClick={() => {
              submitted.current = false;
              setPhase("select");
              setResult(null);
              setQuizId(null);
              setQuestions([]);
              setSections([]);
              sectionsRef.current = [];
            }}
          >
            Change subjects
          </button>
          <Link className="btn-secondary" href="/">
            Back to home
          </Link>
        </div>
      </section>
    );
  }

  /* -------------------------------- Quiz -------------------------------- */
  if (!current || !currentSection) {
    return (
      <section className="quiz-start">
        <p className="muted">No questions available for this mock exam.</p>
        <button className="btn-primary" onClick={() => setPhase("select")}>
          Back to subject selection
        </button>
      </section>
    );
  }

  return (
    <section className="quiz-body mock-quiz arena-quiz">
      <div className="quiz-head arena-quiz-head">
        <div className="mock-head-left">
          <span className="subject-pill">
            <i
              className={`fa-solid ${
                currentSection.icon || getSubjectIcon(currentSection.slug)
              }`}
              style={{ marginRight: 6 }}
            />
            {currentSection.name}
          </span>
          <span className="progress-text">
            Subject {sectionIndex + 1}/{sections.length} · Question{" "}
            {sectionQuestionIndex + 1}/{currentSection.questionIds.length}
          </span>
        </div>
        <div className="mock-timers">
          <button
            type="button"
            className="sound-toggle-btn arena-sound-btn"
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              setSoundEnabled(next);
            }}
            title="Toggle sound"
            aria-label={soundOn ? "Mute sound" : "Unmute sound"}
          >
            {soundOn ? "🔊" : "🔇"}
          </button>
          <div
            className={`timer-pill timer-pill-subject ${
              remainingSubject <= 10
                ? "danger"
                : remainingSubject <= 60
                ? "warn"
                : ""
            }`}
            role="timer"
            aria-live="polite"
            aria-label={`${Math.floor(remainingSubject / 60)} minutes ${
              remainingSubject % 60
            } seconds left in ${currentSection.name}`}
          >
            <i className="fas fa-clock" />
            <span>
              <small>Subject</small>
              <strong className="timer">{subjectTimeLabel}</strong>
            </span>
          </div>
          <div
            className={`timer-pill timer-pill-total ${
              remainingTotal <= 60 ? "danger" : ""
            }`}
            title="Total mock time remaining"
          >
            <i className="fas fa-hourglass-half" />
            <span>
              <small>Total</small>
              <strong className="timer">{totalTimeLabel}</strong>
            </span>
          </div>
        </div>
      </div>

      <div className="mock-section-tabs" aria-label="Mock exam subjects">
        {sections.map((section, si) => {
          const status =
            si < sectionIndex
              ? "done"
              : si === sectionIndex
              ? "current"
              : "locked";
          return (
            <div
              key={section.slug}
              className={`mock-section-tab ${status}`}
              title={`${section.name} (${section.questionIds.length} questions)`}
            >
              <span className="mock-section-num">
                {si < sectionIndex ? "✓" : si + 1}
              </span>
              <span className="mock-section-name">{section.name}</span>
            </div>
          );
        })}
      </div>

      <div className="progress-bar arena-progress">
        <div
          className="progress-fill"
          style={{
            width: `${
              questions.length ? (answeredCount / questions.length) * 100 : 0
            }%`,
          }}
        />
      </div>

      <div
        className="cbt-palette arena-palette"
        role="tablist"
        aria-label={`${currentSection.name} questions`}
      >
        {currentSection.questionIds.map((qid, i) => {
          const qIndex = sectionStart + i;
          const isAnswered = answers[qid] !== undefined;
          const isCurrent = qIndex === index;
          return (
            <button
              key={qid}
              type="button"
              className={`palette-num ${isCurrent ? "current" : ""} ${
                isAnswered ? "answered" : ""
              }`}
              onClick={() => setIndex(qIndex)}
              title={`${currentSection.name} question ${i + 1}${
                isAnswered ? " (Answered)" : " (Unanswered)"
              }`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>

      <div className="question-card arena-question-card">
        {current.passageId && passages[current.passageId] && (
          <Passage passage={passages[current.passageId]} />
        )}
        <h3 className="question-text">
          <RichText text={current.question} marks={current.inline} />
        </h3>

        <div className="options arena-options">
          {current.options.map((opt, oi) => (
            <button
              key={oi}
              type="button"
              className={`option ${
                answers[current.id] === oi ? "selected" : ""
              }`}
              onClick={() => choose(oi)}
            >
              <span className="letter">{LETTERS[oi]}</span>
              <span>
                <RichText text={opt} marks={current.optionInline[oi]} />
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="quiz-nav arena-quiz-nav">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setIndex((i) => Math.max(sectionStart, i - 1))}
          disabled={sectionQuestionIndex === 0}
        >
          ← Previous
        </button>
        {!isLastQuestionInSection ? (
          <button
            type="button"
            className="btn-primary"
            onClick={() =>
              setIndex((i) =>
                Math.min(
                  sectionStart + currentSection.questionIds.length - 1,
                  i + 1
                )
              )
            }
          >
            Next →
          </button>
        ) : isLastSection ? (
          <button
            type="button"
            className="btn-primary"
            onClick={() => advanceSection(true)}
            disabled={answeredCount === 0}
          >
            <i className="fas fa-flag-checkered" /> Submit ({answeredCount}/
            {questions.length})
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary"
            onClick={() => advanceSection(true)}
          >
            Next: {sections[sectionIndex + 1]?.name} →
          </button>
        )}
      </div>

      {!isLastSection && !isLastQuestionInSection && (
        <div className="mock-finish-early-row">
          <button
            type="button"
            className="mock-finish-early"
            onClick={() => advanceSection(true)}
          >
            Finish {currentSection.name} early →{" "}
            {sections[sectionIndex + 1]?.name}
          </button>
        </div>
      )}
    </section>
  );
}

/* ------------------------ Result weekly mini-board ------------------------ */
function MockWeeklyBoard() {
  const [ranking, setRanking] = useState<WeeklyRanking | null>(null);
  const [storedNickname] = useLocalStorage("nickname");

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ limit: "10" });
    if (storedNickname.trim()) query.set("nickname", storedNickname.trim());
    void (async () => {
      try {
        const res = await fetch(`/api/weekly?${query.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && active) {
          setRanking((await res.json()) as WeeklyRanking);
        }
      } catch {
        /* ignore network error */
      }
    })();
    return () => {
      active = false;
    };
  }, [storedNickname]);

  if (!ranking) {
    return (
      <p className="muted" style={{ padding: "24px 0", textAlign: "center" }}>
        Loading weekly ranking…
      </p>
    );
  }

  if (!ranking.standings.length) {
    return (
      <p className="muted" style={{ padding: "24px 0", textAlign: "center" }}>
        No mock attempts recorded this week yet. Be the first on the board!
      </p>
    );
  }

  return (
    <div className="mini-lb-wrap" style={{ margin: "14px 0" }}>
      <p className="muted small" style={{ marginBottom: 8 }}>
        {ranking.weekLabel} · best mock of the week · top 3 earn 30 / 20 / 10
        points + ₦300 / ₦200 / ₦100 wallet rewards
      </p>
      <div className="lb-list">
        {ranking.standings.map((row) => {
          const isMe = Boolean(
            storedNickname.trim() &&
              row.nickname.toLowerCase() === storedNickname.trim().toLowerCase()
          );
          return (
            <div
              className={`lb-row ${isMe ? "lb-row-me" : ""}`}
              key={`${row.rank}-${row.nickname}`}
            >
              <div className="lb-line">
                <span className="lb-rank">#{row.rank}</span>
                <span className="lb-name">
                  {row.nickname}
                  {isMe && <span className="me-badge">You</span>}
                </span>
                {row.points > 0 && (
                  <span className="weekly-points-badge">+{row.points} pts</span>
                )}
                <span className="lb-score">
                  {row.score}/{row.total}
                </span>
              </div>
              <span className="muted small">
                {row.percent}% · {formatDuration(row.time_taken)}
              </span>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 14, textAlign: "center" }}>
        <Link
          className="tab-link"
          href="/weekly"
          style={{ display: "inline-block" }}
        >
          View Full Weekly Ranking →
        </Link>
      </div>
    </div>
  );
}

export default MockExam;
