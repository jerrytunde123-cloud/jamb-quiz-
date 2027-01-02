/** Shared domain types. */

/**
 * Most options a question may carry. JAMB rows are four-option; the bank
 * also serves a few five-option cloze questions and a two-option row, so the
 * app renders a variable number of choices rather than assuming four.
 */
export const MAX_OPTIONS = 6;

/** One offset mark inside question/option text (Unicode-scalar offsets). */
export interface InlineMark {
  start: number;
  len: number;
  /** The API's tag: `bold`, `italic`, `underline`, `strike`, `image`, ... */
  kind: string;
  /** Image marks only: absolute `https://` figure URL. */
  url?: string;
  /** Image marks only: where the figure sits relative to the text. */
  position?: "above" | "below";
  /** Image marks only: alternative text. */
  alt?: string | null;
}

/**
 * A reading stimulus shared by several questions — one comprehension passage
 * serving five questions, one cloze serving nine.
 *
 * The question only carries the id; the stimulus itself is looked up in the
 * quiz payload's `passages` map.
 */
export interface PublicPassage {
  id: string;
  /** The bank's own label, e.g. "Comprehension", "Cloze", "ReadingText". */
  kind: string | null;
  title: string | null;
  author: string | null;
  text: string;
  inline: InlineMark[];
}

/**
 * A question exactly as the browser may see it: no answer, no explanation.
 *
 * The bank lives in the UTME Lab API; nothing here is persisted by the app.
 */
export interface PublicQuestion {
  id: string;
  exam: string;
  subject: string;
  question: string;
  inline: InlineMark[];
  options: string[];
  optionInline: InlineMark[][];
  year: number;
  section: string | null;
  /**
   * The stimulus this question depends on, when it has one. The passage
   * itself is in the quiz payload's `passages` map, keyed by this id.
   */
  passageId: string | null;
  /** Mock mode only: slug of the subject this question belongs to. */
  subjectSlug?: string;
}

/** One subject the question bank serves, and how many rows a quiz can use. */
export interface SubjectSummary {
  slug: string;
  name: string;
  /** Verified, answerable questions available for an attempt. */
  count: number;
  compulsory: boolean;
  icon?: string;
}

/** Information about the upstream question bank version and freshness. */
export interface BankVersionInfo {
  version: string;
  etag: string;
  heldQuestions: number;
  verifiedQuestions: number;
  subjectsCount: number;
  lastChecked: string;
}

export interface Attempt {
  id: number;
  subject: string;
  score: number;
  total: number;
  time_taken: number;
  nickname: string;
  created_at: string;
}

export interface Comment {
  id: number;
  name: string;
  message: string;
  created_at: string;
}

export interface QuizPayload {
  quizId: string;
  /** Display name, e.g. "Use of English". */
  subject: string;
  subjectSlug: string;
  questions: PublicQuestion[];
  /**
   * The stimuli the served questions depend on, keyed by passage id. A
   * question with a `passageId` always has its passage here — a stem without
   * its stimulus is never served.
   */
  passages: Record<string, PublicPassage>;
  /** Seconds allowed for the attempt. */
  duration: number;
}

export interface SubmitResult {
  score: number;
  total: number;
  /** Display name of the subject. */
  subject: string;
  timeTaken: number;
  /** questionId -> correct option index, for the review screen. */
  answers: Record<string, number>;
  /** questionId -> the option the learner picked. */
  chosen: Record<string, number>;
}

/* ------------------------------ JAMB Mock ------------------------------ */

export interface MockSubjectMeta {
  slug: string;
  name: string;
  icon?: string;
}

export interface MockSection extends MockSubjectMeta {
  /** Question ids (already scoped to this mock attempt) in this section. */
  questionIds: string[];
}

export interface MockQuizPayload {
  quizId: string;
  mode: "mock";
  subjects: MockSubjectMeta[];
  sections: MockSection[];
  questions: PublicQuestion[];
  passages: Record<string, PublicPassage>;
  /** Seconds allowed for the whole mock (4 subjects x 5 minutes). */
  duration: number;
  /** Seconds allowed for each subject section. */
  perSubjectDuration: number;
}

export interface MockSubjectScore {
  slug: string;
  name: string;
  score: number;
  total: number;
}

export interface MockSubmitResult extends SubmitResult {
  mode: "mock";
  breakdown: MockSubjectScore[];
  weeklyRank: number | null;
  weeklyPoints: number;
  weeklyPlayers: number;
  weekKey: string;
}

/* --------------------------- Weekly Ranking --------------------------- */

export interface WeeklyStanding {
  rank: number;
  nickname: string;
  score: number;
  total: number;
  percent: number;
  time_taken: number;
  /** Points earned from this week's placement (top 3 only). */
  points: number;
  /** Points accumulated across all weeks including this one. */
  totalPoints: number;
  created_at: string;
  isMe?: boolean;
}

export interface WeeklyRanking {
  weekKey: string;
  weekLabel: string;
  startDate: string;
  endDate: string;
  standings: WeeklyStanding[];
  totalPlayers: number;
  /** The requesting nickname's standing for this week, when present. */
  me: WeeklyStanding | null;
  /** Rank -> points mapping for the top finishers. */
  pointsTable: number[];
}

export interface PastWeekWinner {
  week_key: string;
  week_label: string;
  rank: number;
  nickname: string;
  score: number;
  total: number;
  points: number;
}

/* ---------------------- All-Subject Weekly Ranking ---------------------- */

export interface SubjectWeeklyStanding {
  rank: number;
  nickname: string;
  /** Slug of the subject quiz that produced the learner's best attempt. */
  subject: string;
  score: number;
  total: number;
  percent: number;
  time_taken: number;
  /** Wallet prize for this rank (0 outside the top 5). */
  rewardKobo: number;
  created_at: string;
  isMe?: boolean;
}

export interface SubjectWeeklyRanking {
  weekKey: string;
  weekLabel: string;
  startDate: string;
  endDate: string;
  standings: SubjectWeeklyStanding[];
  totalPlayers: number;
  /** The requesting nickname's standing for this week, when present. */
  me: SubjectWeeklyStanding | null;
  /** Rank -> wallet reward in kobo for the top finishers. */
  rewardsKobo: number[];
}

/** Submit response for a single-subject quiz, including its weekly rank. */
export interface SubjectSubmitResult extends SubmitResult {
  weeklyRank: number | null;
  weeklyPlayers: number;
  weeklyRewardKobo: number;
}
