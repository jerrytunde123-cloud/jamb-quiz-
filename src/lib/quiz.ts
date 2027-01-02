/**
 * Quiz domain logic. All of it runs on the server so that correct answers
 * are never shipped to the browser and scores cannot be forged.
 *
 * The question bank itself is not stored here: it comes from the UTME Lab API
 * at quiz start. Only in-flight sessions (question ids + answer key + option
 * counts), graded attempts, likes and comments live in the database.
 */
import { randomUUID } from "node:crypto";
import { query, queryOne, run, transaction } from "./turso";
import {
  fetchBankVersion,
  listSubjects,
  pickQuestions,
  revalidateQuestionBank,
  slugify,
} from "./utmelab";
import {
  MOCK_SECONDS_PER_SUBJECT,
  MOCK_SUBJECT_COUNT,
  MOCK_TOTAL_SECONDS,
  computeWeekStandings,
  ensureMockTables,
  getWeekKey,
  normalizeNicknameKey,
  refreshWeeklyAwards,
} from "./weekly";
import {
  computeSubjectWeekStandings,
  refreshSubjectWeeklyAwards,
} from "./subject-weekly";
import {
  MAX_OPTIONS,
  type Attempt,
  type BankVersionInfo,
  type Comment,
  type MockQuizPayload,
  type MockSection,
  type MockSubjectMeta,
  type MockSubjectScore,
  type MockSubmitResult,
  type PublicPassage,
  type PublicQuestion,
  type QuizPayload,
  type SubjectSubmitResult,
  type SubjectSummary,
  type SubjectWeeklyStanding,
  type WeeklyStanding,
} from "./types";

/** Questions per attempt (matches the original UTME Lab behaviour). */
export const QUESTIONS_PER_QUIZ = 15;
/** Seconds allowed per attempt. */
export const QUIZ_DURATION_SECONDS = 5 * 60;
/** How long a quiz session stays valid before it is discarded. */
const SESSION_TTL_MINUTES = 30;

/**
 * Every subject the question bank can serve.
 *
 * The home page and the leaderboard render even when the API is unreachable,
 * so a failure degrades to an empty grid instead of a crashed page.
 */
export async function getSubjects(): Promise<SubjectSummary[]> {
  try {
    return await listSubjects();
  } catch (err) {
    console.error(
      "[utmelab] subject list failed:",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}

/** Resolve a URL segment (slug or name) to a subject. Case-insensitive. */
export async function resolveSubject(
  slug: string
): Promise<SubjectSummary | null> {
  const subjects = await getSubjects();
  const decoded = decodeURIComponent(slug).trim();
  const wantedSlug = slugify(decoded);
  return (
    subjects.find(
      (s) => s.slug === decoded.toLowerCase() || slugify(s.name) === wantedSlug
    ) ?? null
  );
}

/**
 * Create a quiz session.
 *
 * The questions and their answer key are fetched together from the API. The
 * questions go to the browser; the key is written to the session row and is
 * the only thing grading trusts — so neither the client nor a later API
 * outage can change a result.
 */
export async function createQuiz(
  subject: SubjectSummary
): Promise<QuizPayload | null> {
  const { questions, answerKey, optionCounts, passages } = await pickQuestions(
    subject,
    QUESTIONS_PER_QUIZ
  );
  if (!questions.length) return null;

  const sessionId = randomUUID();

  // The session stores the key *and* each question's option count, so
  // grading can tell an option that exists from one the question never had.
  const stored = JSON.stringify({ answers: answerKey, optionCounts });

  await run(
    `INSERT INTO sessions (session_id, subject, subject_name, answer_key, used, created_at)
     VALUES (?, ?, ?, ?, 0, datetime('now'))`,
    [sessionId, subject.slug, subject.name, stored]
  );

  return {
    quizId: sessionId,
    subject: subject.name,
    subjectSlug: subject.slug,
    questions,
    passages,
    duration: QUIZ_DURATION_SECONDS,
  };
}

/** The grading material a session carries. */
interface StoredKey {
  /** "mock" marks a 4-subject mock session; absent means a single-subject quiz. */
  mode?: "mock";
  /** question id -> correct option index. */
  answers: Record<string, number>;
  /** question id -> how many options that question has. */
  optionCounts: Record<string, number>;
  /** Mock sessions only: the subjects and their per-section question ids. */
  subjects?: MockSubjectMeta[];
  sections?: MockSection[];
}

/**
 * Parse a stored answer key, returning null when it is unusable.
 *
 * The current shape is `{ answers, optionCounts }`. A flat `{ id: index }`
 * object is also accepted, so a session written before the option counts
 * were captured still grades.
 */
function parseAnswerKey(raw: string): StoredKey | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

  const obj = parsed as Record<string, unknown>;
  const nested = obj.answers;
  const isNested = Boolean(
    nested && typeof nested === "object" && !Array.isArray(nested)
  );
  const source: Record<string, unknown> = isNested
    ? (nested as Record<string, unknown>)
    : obj;
  const countsSource: Record<string, unknown> =
    obj.optionCounts && typeof obj.optionCounts === "object"
      ? (obj.optionCounts as Record<string, unknown>)
      : {};

  const answers: Record<string, number> = {};
  const optionCounts: Record<string, number> = {};
  for (const [id, value] of Object.entries(source)) {
    const index = Number(value);
    // The bank serves four-option rows and a few five-option cloze
    // questions, so the valid range is the widest one, not 0-3.
    if (!Number.isInteger(index) || index < 0 || index >= MAX_OPTIONS) continue;
    answers[id] = index;
    const count = Number(countsSource[id]);
    if (Number.isInteger(count) && count >= 2 && count <= MAX_OPTIONS) {
      optionCounts[id] = count;
    }
  }
  if (!Object.keys(answers).length) return null;

  const mode = isNested && obj.mode === "mock" ? ("mock" as const) : undefined;

  let sections: MockSection[] | undefined;
  if (isNested && Array.isArray(obj.sections)) {
    const validated: MockSection[] = [];
    for (const raw of obj.sections) {
      if (!raw || typeof raw !== "object") continue;
      const s = raw as Record<string, unknown>;
      if (typeof s.slug !== "string" || typeof s.name !== "string") continue;
      const ids = Array.isArray(s.questionIds)
        ? s.questionIds.filter((id): id is string => typeof id === "string")
        : [];
      if (!ids.length) continue;
      validated.push({
        slug: s.slug,
        name: s.name,
        icon: typeof s.icon === "string" ? s.icon : undefined,
        questionIds: ids,
      });
    }
    if (validated.length) sections = validated;
  }

  let subjects: MockSubjectMeta[] | undefined;
  if (isNested && Array.isArray(obj.subjects)) {
    subjects = obj.subjects
      .filter(
        (s): s is Record<string, unknown> =>
          Boolean(s) && typeof s === "object" && typeof (s as Record<string, unknown>).slug === "string"
      )
      .map((s) => ({
        slug: String(s.slug),
        name: String(s.name ?? s.slug),
        icon: typeof s.icon === "string" ? s.icon : undefined,
      }));
  }

  return { mode, answers, optionCounts, sections, subjects };
}

/**
 * Grade a submitted attempt.
 *
 * The set of questions is taken from the server-side session, never from the
 * client, so a learner cannot submit answers for questions they were not served.
 */
export async function submitQuiz(input: {
  quizId: string;
  answers: Record<string, number>;
  nickname?: string;
  timeTaken?: number;
  userId?: string | null;
}): Promise<SubjectSubmitResult | { error: string }> {
  const { quizId } = input;
  if (!quizId) return { error: "Missing quizId" };

  const session = await queryOne<{
    subject: string;
    subject_name: string;
    answer_key: string;
    used: number;
  }>(
    `SELECT subject, subject_name, answer_key, used
       FROM sessions WHERE session_id = ?`,
    [quizId]
  );
  if (!session) return { error: "Invalid or expired quiz session" };
  if (Number(session.used) === 1) {
    return { error: "This quiz has already been submitted" };
  }

  // Expire old sessions.
  await run(`DELETE FROM sessions WHERE used = 0 AND created_at < datetime('now', ?)`, [
    `-${SESSION_TTL_MINUTES} minutes`,
  ]);

  const key = parseAnswerKey(session.answer_key);
  if (!key) return { error: "Corrupt quiz session" };
  if (key.mode === "mock") {
    return { error: "This is a mock exam session; submit it from the mock exam page." };
  }
  const ids = Object.keys(key.answers);

  const chosen: Record<string, number> = {};
  const answers: Record<string, number> = {};
  let score = 0;

  for (const id of ids) {
    const pick = Number(input.answers?.[id]);
    // A pick outside the question's own options is not an answer, whatever
    // the widest option count in the bank is.
    const limit = key.optionCounts[id] ?? MAX_OPTIONS;
    const valid =
      Number.isInteger(pick) && pick >= 0 && pick < limit ? pick : -1;
    chosen[id] = valid;
    answers[id] = key.answers[id];
    if (valid === key.answers[id]) score++;
  }

  const nickname =
    (input.nickname || "Anonymous").trim().slice(0, 40) || "Anonymous";
  const timeTaken = Math.max(
    0,
    Math.min(Number(input.timeTaken) || 0, 24 * 60 * 60)
  );

  await transaction([
    {
      sql: `INSERT INTO attempts (subject, score, total, time_taken, nickname, user_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
      args: [
        session.subject,
        score,
        ids.length,
        timeTaken,
        nickname,
        input.userId ?? null,
      ],
    },
    {
      sql: `UPDATE sessions SET used = 1 WHERE session_id = ?`,
      args: [quizId],
    },
  ]);

  // Refresh the separate all-subject weekly board so every subject quiz can
  // rank the learner and completed weeks keep their top-five snapshot.
  const weekKey = getWeekKey();
  let subjectStandings: SubjectWeeklyStanding[] = [];
  try {
    subjectStandings = await refreshSubjectWeeklyAwards(weekKey);
  } catch (err) {
    console.warn(
      "[subject-weekly] could not refresh awards:",
      err instanceof Error ? err.message : err
    );
    try {
      subjectStandings = await computeSubjectWeekStandings(weekKey);
    } catch {
      subjectStandings = [];
    }
  }
  const myKey = normalizeNicknameKey(nickname);
  const myStanding = subjectStandings.find(
    (row) => normalizeNicknameKey(row.nickname) === myKey
  );

  return {
    score,
    total: ids.length,
    subject: session.subject_name || session.subject,
    timeTaken,
    answers,
    chosen,
    weeklyRank: myStanding?.rank ?? null,
    weeklyPlayers: subjectStandings.length,
    weeklyRewardKobo: myStanding?.rewardKobo ?? 0,
  };
}

/** Top attempts for a subject slug. */
export async function getLeaderboard(
  subject: string,
  limit = 20
): Promise<Attempt[]> {
  const rows = await query<{
    id: number;
    subject: string;
    score: number;
    total: number;
    time_taken: number;
    nickname: string;
    created_at: string;
  }>(
    `SELECT id, subject, score, total, time_taken, nickname, created_at
       FROM attempts
      WHERE subject = ?
      ORDER BY score DESC, time_taken ASC, created_at ASC
      LIMIT ?`,
    [subject, limit]
  );
  return rows.map((r) => ({
    id: Number(r.id),
    subject: r.subject,
    score: Number(r.score),
    total: Number(r.total),
    time_taken: Number(r.time_taken),
    nickname: r.nickname,
    created_at: r.created_at,
  }));
}

/** Attempts + likes for a subject slug. */
export async function getStats(
  subject: string
): Promise<{ attempts: number; likes: number }> {
  const a = await queryOne<{ c: number }>(
    `SELECT COUNT(*) AS c FROM attempts WHERE subject = ?`,
    [subject]
  );
  const l = await queryOne<{ count: number }>(
    `SELECT count FROM likes WHERE subject = ?`,
    [subject]
  );
  return {
    attempts: Number(a?.c ?? 0),
    likes: Number(l?.count ?? 0),
  };
}

/** Increment (once per browser session) the like counter for a subject. */
export async function likeSubject(subject: string): Promise<number> {
  await run(
    `INSERT INTO likes (subject, count) VALUES (?, 1)
     ON CONFLICT(subject) DO UPDATE SET count = count + 1`,
    [subject]
  );
  const row = await queryOne<{ count: number }>(
    `SELECT count FROM likes WHERE subject = ?`,
    [subject]
  );
  return Number(row?.count ?? 0);
}

/** Recent comments for a subject slug. */
export async function getComments(
  subject: string,
  limit = 50
): Promise<Comment[]> {
  const rows = await query<{
    id: number;
    name: string;
    message: string;
    created_at: string;
  }>(
    `SELECT id, name, message, created_at FROM comments
      WHERE subject = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?`,
    [subject, limit]
  );
  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    message: r.message,
    created_at: r.created_at,
  }));
}

/** Add a comment. */
export async function addComment(input: {
  subject: string;
  name?: string;
  message: string;
  userId?: string | null;
}): Promise<{ error: string } | { ok: true }> {
  const message = (input.message ?? "").trim();
  if (!message) return { error: "Empty message" };
  if (message.length > 400) {
    return { error: "Message is too long (max 400 characters)" };
  }

  const name = (input.name || "Guest").trim().slice(0, 40) || "Guest";

  await run(
    `INSERT INTO comments (subject, name, message, user_id, created_at)
     VALUES (?, ?, ?, ?, datetime('now'))`,
    [input.subject ?? "", name, message, input.userId ?? null]
  );
  return { ok: true };
}

export interface AdminStats {
  totalAttempts: number;
  totalComments: number;
  totalLikes: number;
  cacheEntries: number;
  subjectAttempts: Array<{ subject: string; count: number; avg_score: number }>;
  bankVersion?: BankVersionInfo | null;
}

export { fetchBankVersion, revalidateQuestionBank };

/** Dashboard statistics for administrative overview. */
export async function getAdminStats(): Promise<AdminStats> {
  try {
    const [attempts, comments, likes, cacheEntries, subjectAttempts, bankVersion] =
      await Promise.all([
        queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM attempts`),
        queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM comments`),
        queryOne<{ s: number }>(`SELECT COALESCE(SUM(count), 0) AS s FROM likes`),
        queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM app_cache`),
        query<{ subject: string; count: number; avg_score: number }>(
          `SELECT LOWER(subject) AS subject, COUNT(*) AS count, ROUND(AVG(score), 1) AS avg_score 
           FROM attempts GROUP BY LOWER(subject) ORDER BY count DESC LIMIT 20`
        ),
        fetchBankVersion().catch(() => null),
      ]);

    const catalog = await getSubjects().catch(() => []);
    const nameMap = new Map<string, string>();
    for (const s of catalog) {
      nameMap.set(s.slug.toLowerCase(), s.name);
    }

    return {
      totalAttempts: Number(attempts?.c ?? 0),
      totalComments: Number(comments?.c ?? 0),
      totalLikes: Number(likes?.s ?? 0),
      cacheEntries: Number(cacheEntries?.c ?? 0),
      bankVersion,
      subjectAttempts: subjectAttempts.map((r) => {
        const rawSlug = r.subject.toLowerCase();
        const displayName =
          nameMap.get(rawSlug) ||
          rawSlug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        return {
          subject: displayName,
          count: Number(r.count),
          avg_score: Number(r.avg_score || 0),
        };
      }),
    };
  } catch (err) {
    console.error(
      "[admin] getAdminStats error:",
      err instanceof Error ? err.message : err
    );
    return {
      totalAttempts: 0,
      totalComments: 0,
      totalLikes: 0,
      cacheEntries: 0,
      bankVersion: null,
      subjectAttempts: [],
    };
  }
}

/* ------------------------------ JAMB Mock ------------------------------ */

/** Use of English is compulsory for every JAMB candidate. */
function isCompulsoryEnglish(subject: SubjectSummary): boolean {
  const slug = slugify(subject.slug);
  const name = slugify(subject.name);
  return (
    Boolean(subject.compulsory) ||
    slug === "use-of-english" ||
    slug === "english-language" ||
    name === "use-of-english" ||
    name === "english-language"
  );
}

/**
 * Validate the four selected subjects for a mock exam and put Use of English
 * first. Exactly four distinct subjects are required, and English must be one
 * of them.
 */
export async function resolveMockSubjects(
  inputSlugs: string[]
): Promise<{ subjects: SubjectSummary[]; error?: undefined } | { subjects?: undefined; error: string }> {
  const catalog = await getSubjects();
  if (!catalog.length) {
    return { error: "The subject catalogue is unavailable right now. Try again shortly." };
  }

  const uniqueSlugs: string[] = [];
  for (const raw of inputSlugs ?? []) {
    const slug = slugify(String(raw ?? ""));
    if (slug && !uniqueSlugs.includes(slug)) uniqueSlugs.push(slug);
  }
  if (uniqueSlugs.length !== MOCK_SUBJECT_COUNT) {
    return { error: `Choose exactly ${MOCK_SUBJECT_COUNT} subjects for the mock exam.` };
  }

  const resolved: SubjectSummary[] = [];
  for (const slug of uniqueSlugs) {
    const match =
      catalog.find((s) => s.slug === slug) ??
      catalog.find((s) => slugify(s.name) === slug);
    if (!match) return { error: `Subject "${slug}" was not found.` };
    resolved.push(match);
  }

  const english =
    resolved.find((s) => s.slug === "use-of-english") ??
    resolved.find(isCompulsoryEnglish);
  if (!english) {
    return { error: "Use of English is compulsory for the JAMB mock exam." };
  }

  // English always comes first; the other three keep the order picked.
  return {
    subjects: [english, ...resolved.filter((s) => s.slug !== english.slug)],
  };
}

/**
 * Create a 4-subject mock session.
 *
 * Each subject contributes up to 15 questions (5 minutes each, 20 minutes
 * total). Question and passage ids are prefixed with the subject slug so ids
 * can never collide across subjects in the combined answer key.
 */
export async function createMockQuiz(
  inputSlugs: string[]
): Promise<MockQuizPayload | { error: string }> {
  const resolved = await resolveMockSubjects(inputSlugs);
  if (resolved.error || !resolved.subjects) {
    return { error: resolved.error ?? "Could not prepare the mock exam." };
  }
  const subjects = resolved.subjects;

  const picks = await Promise.all(
    subjects.map(async (subject) => ({
      subject,
      picked: await pickQuestions(subject, QUESTIONS_PER_QUIZ),
    }))
  );

  for (const { subject, picked } of picks) {
    if (!picked.questions.length) {
      return { error: `No questions are available for ${subject.name} right now.` };
    }
  }

  const questions: PublicQuestion[] = [];
  const passages: Record<string, PublicPassage> = {};
  const answers: Record<string, number> = {};
  const optionCounts: Record<string, number> = {};
  const sections: MockSection[] = [];
  const storedSubjects: MockSubjectMeta[] = [];

  for (const { subject, picked } of picks) {
    const scope = (id: string) => `${subject.slug}:${id}`;
    const questionIds: string[] = [];

    for (const question of picked.questions) {
      const scopedId = scope(question.id);
      const scopedPassageId = question.passageId
        ? scope(question.passageId)
        : null;

      if (question.passageId && picked.passages[question.passageId]) {
        passages[scopedPassageId as string] = picked.passages[question.passageId];
      }

      questions.push({
        ...question,
        id: scopedId,
        passageId: scopedPassageId,
        subject: subject.name,
        subjectSlug: subject.slug,
      });
      questionIds.push(scopedId);
      answers[scopedId] = picked.answerKey[question.id];
      optionCounts[scopedId] =
        picked.optionCounts[question.id] ?? question.options.length;
    }

    sections.push({
      slug: subject.slug,
      name: subject.name,
      icon: subject.icon,
      questionIds,
    });
    storedSubjects.push({
      slug: subject.slug,
      name: subject.name,
      icon: subject.icon,
    });
  }

  const sessionId = randomUUID();
  const storedKey: StoredKey = {
    mode: "mock",
    answers,
    optionCounts,
    subjects: storedSubjects,
    sections,
  };

  await run(
    `INSERT INTO sessions (session_id, subject, subject_name, answer_key, used, created_at)
     VALUES (?, ?, ?, ?, 0, datetime('now'))`,
    [sessionId, "jamb-mock", "JAMB Mock Exam", JSON.stringify(storedKey)]
  );

  return {
    quizId: sessionId,
    mode: "mock",
    subjects: storedSubjects,
    sections,
    questions,
    passages,
    duration: MOCK_TOTAL_SECONDS,
    perSubjectDuration: MOCK_SECONDS_PER_SUBJECT,
  };
}

/**
 * Grade and record a 4-subject mock attempt, then refresh this week's ranking
 * so the top three immediately receive their points.
 */
export async function submitMockQuiz(input: {
  quizId: string;
  answers: Record<string, number>;
  nickname?: string;
  timeTaken?: number;
  userId?: string | null;
}): Promise<MockSubmitResult | { error: string }> {
  const { quizId } = input;
  if (!quizId) return { error: "Missing quizId" };

  const session = await queryOne<{
    subject: string;
    subject_name: string;
    answer_key: string;
    used: number;
  }>(
    `SELECT subject, subject_name, answer_key, used
       FROM sessions WHERE session_id = ?`,
    [quizId]
  );
  if (!session) return { error: "Invalid or expired quiz session" };
  if (Number(session.used) === 1) {
    return { error: "This mock exam has already been submitted" };
  }

  await run(`DELETE FROM sessions WHERE used = 0 AND created_at < datetime('now', ?)`, [
    `-${SESSION_TTL_MINUTES} minutes`,
  ]);

  const key = parseAnswerKey(session.answer_key);
  if (!key) return { error: "Corrupt quiz session" };
  if (key.mode !== "mock" || !key.sections?.length) {
    return { error: "This session is not a mock exam" };
  }

  const ids = Object.keys(key.answers);
  const chosen: Record<string, number> = {};
  const answers: Record<string, number> = {};
  let score = 0;

  for (const id of ids) {
    const pick = Number(input.answers?.[id]);
    const limit = key.optionCounts[id] ?? MAX_OPTIONS;
    const valid =
      Number.isInteger(pick) && pick >= 0 && pick < limit ? pick : -1;
    chosen[id] = valid;
    answers[id] = key.answers[id];
    if (valid === key.answers[id]) score++;
  }

  const breakdown: MockSubjectScore[] = key.sections.map((section) => {
    let sectionScore = 0;
    let sectionTotal = 0;
    for (const id of section.questionIds) {
      if (!(id in key.answers)) continue;
      sectionTotal++;
      if (chosen[id] === key.answers[id]) sectionScore++;
    }
    return {
      slug: section.slug,
      name: section.name,
      score: sectionScore,
      total: sectionTotal,
    };
  });

  const nickname =
    (input.nickname || "Anonymous").trim().slice(0, 40) || "Anonymous";
  const timeTaken = Math.max(
    0,
    Math.min(Number(input.timeTaken) || 0, MOCK_TOTAL_SECONDS)
  );
  const weekKey = getWeekKey();

  try {
    await ensureMockTables();
  } catch (err) {
    console.error(
      "[mock] leaderboard tables unavailable:",
      err instanceof Error ? err.message : err
    );
    return { error: "The mock leaderboard is unavailable right now. Please try again." };
  }

  await transaction([
    {
      sql: `INSERT INTO mock_attempts
              (nickname, user_id, score, total, time_taken, subjects, week_key, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      args: [
        nickname,
        input.userId ?? null,
        score,
        ids.length,
        timeTaken,
        JSON.stringify(breakdown),
        weekKey,
      ],
    },
    {
      sql: `UPDATE sessions SET used = 1 WHERE session_id = ?`,
      args: [quizId],
    },
  ]);

  let standings: WeeklyStanding[] = [];
  try {
    standings = await refreshWeeklyAwards(weekKey);
  } catch (err) {
    console.warn(
      "[weekly] could not refresh awards:",
      err instanceof Error ? err.message : err
    );
    try {
      standings = await computeWeekStandings(weekKey);
    } catch {
      standings = [];
    }
  }

  const myKey = normalizeNicknameKey(nickname);
  const myStanding = standings.find(
    (row) => normalizeNicknameKey(row.nickname) === myKey
  );

  return {
    mode: "mock",
    score,
    total: ids.length,
    subject: "JAMB Mock Exam",
    timeTaken,
    answers,
    chosen,
    breakdown,
    weeklyRank: myStanding?.rank ?? null,
    weeklyPoints: myStanding?.points ?? 0,
    weeklyPlayers: standings.length,
    weekKey,
  };
}
