# JAMB Quiz · UTME Lab

A modern rebuild of the UTME Lab quiz app: **Next.js 16 (App Router) + TypeScript**,
**Turso** (libSQL) for app data, and the
**UTME Lab question API** for the question bank.

Learners unlock the app each local day by joining the WhatsApp channels, pick a
nickname, choose a subject, and answer **15 questions in 5 minutes**. Once unlocked,
the gate stays open for the rest of the day and resets at midnight (local time).
Scoring happens **on the server** — the answer key is never sent to the browser.

---

## Quick start

```bash
npm install
cp .env.example .env.local     # fill in the values
npm run db:push                # create the app tables
npm run dev
```

The app is at <http://localhost:3000>.

### Upgrading an existing database

Databases created before the question bank moved to the API still have a
`questions` table and the old `sessions` shape. Run the migration once:

```bash
npm run db:migrate
npm run db:push
```

### Running locally without Turso

Set a `file:` URL and the app uses a local libSQL database instead of Turso:

```bash
# .env.local
TURSO_DATABASE_URL=file:./dev.db
```

Then create the schema:

```bash
npm run db:push
```

There is no local question seed: quiz questions come from the API, so
`UTMELAB_API_KEY` must be set even in development.

---

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:flow` | End-to-end check of the quiz + grading flow (hits the live question API) |
| `npm run db:push` | Apply `db/schema.sql` to Turso |
| `npm run db:migrate` | Apply pending `db/migrations/*.sql` once each |

---

## Architecture

```
src/
  app/
    page.tsx                    # home: channel gate → nickname → subject grid + mock/weekly
    quiz/[subject]/page.tsx     # a quiz for one subject
    mock/page.tsx               # 4-subject JAMB mock exam (English compulsory)
    weekly/page.tsx             # weekly mock ranking + previous winners
    leaderboard/[subject]/      # leaderboard + comment wall
    sign-in/                    # Better Auth email/password
    admin/                      # admin overview
    api/
      auth/[...all]/            # Better Auth handler
      subjects/                 # GET  list of subjects (from the API)
      quiz/[subject]/           # GET  start a quiz (questions, no answers)
      quiz/submit/              # POST grade an attempt
      mock/start/               # POST start a 4-subject mock (60 questions)
      mock/submit/              # POST grade a mock + refresh weekly ranking
      weekly/                   # GET  current weekly mock ranking
      leaderboard/[subject]/    # GET  top attempts
      stats/[subject]/          # GET  attempts + likes
      like/[subject]/           # POST increment the like counter
      comments/                 # POST add a comment
      comments/[subject]/       # GET  list comments
      track/                    # POST page-view + share analytics beacon
  components/                   # client components (Home, Quiz, MockExam, WeeklyRanking, …)
  lib/
    turso.ts                    # database access (Turso Cloud or local SQLite/libSQL)
    quiz.ts                     # quiz + mock domain logic — sessions, grading, leaderboards
    weekly.ts                   # weekly mock ranking, points and past winners
    analytics.ts                # traffic + share analytics queries
    client-tracking.ts          # browser helpers for the analytics beacon
    utmelab.ts                  # UTME Lab question API client
    auth.ts                     # Admin key guard
    types.ts                    # shared domain types
    use-local-storage.ts        # React hook for localStorage without effects
db/
  schema.sql                    # app tables
  migrations/                   # one-off SQL for existing databases
scripts/                        # CLI helpers (schema push, migration, flow test)
```

### The question bank lives in the API

There is no local question table and no question JSON file. A quiz start calls the
UTME Lab API once for the subject's verified questions **with their answer key**,
keeps the key server-side in the `sessions` row, and sends only the questions to
the browser. Nothing about the bank is mirrored, so a bank change is picked up on
the next attempt.

The subject grid and the leaderboard titles come from the API's keyless
`/public/exams` catalogue, which also carries each subject's verified count.
The catalogue is memoised for five minutes per server instance.

### Grading is server-side

`POST /api/quiz/submit` receives a `quizId` and a map of answers. The server:

1. Loads the session from the `sessions` table. Unknown or already-used sessions are rejected.
2. Takes the question ids **and the answer key from the session**, never from the request —
   so a learner cannot submit answers for questions they were never served.
3. Scores only option indices inside the question's own option count. The bank
   serves two to six options per row, so the range is not fixed — the session
   records each question's count, and an index the question does not have is
   not an answer.
4. Records the attempt and marks the session used, in one atomic transaction.

The browser is served questions without their answers, and receives the answer
key back only in the submit response (for the review screen).

### 4-subject JAMB mock mode

`/mock` lets a learner sit a full JAMB-style mock:

* **Use of English is compulsory** — the selection screen locks it in and the
  server rejects any 4-subject payload that does not include it
  (`resolveMockSubjects`).
* Pick any **3 other subjects**; each subject serves up to 15 questions.
* Each subject gets its **own 5-minute timer**; the whole mock has a **20-minute**
  cap. When a subject's timer expires the exam moves to the next subject
  automatically, and the attempt is submitted when the last subject (or the
  overall clock) runs out.
* Question and passage ids are prefixed with the subject slug so the combined
  answer key can never collide across subjects. Grading still happens
  server-side in `POST /api/mock/submit`, which returns the total score, a
  per-subject breakdown, and the learner's new weekly rank.

### Weekly ranking & points

Every completed mock is stored in `mock_attempts` with its week (Monday UTC).
A learner's weekly score is their **best mock of that week** (out of 60);
ties are broken by fastest time and then earliest submission.

* The **top 3** each week earn **30 / 20 / 10 points**; the snapshot is stored
  in `weekly_awards` so points accumulate across weeks.
* The home dashboard shows the current week's top 3 to **every visitor**, plus
  the signed-in nickname's own rank, score and weekly points.
* `/weekly` shows the full standings, the points rules, the viewer's rank and
  previous weeks' top 3.

### Mock Arena (mobile-first Android experience)

`/mock` and `/weekly` live in their own app-style shell (`ArenaShell`) instead
of the desktop Success Academy layout: midnight-indigo aurora backdrop, violet
/ cyan accents, lime points, a sticky app bar and a bottom tab bar
(Home · Mock · Weekly). The home page keeps its identity but carries matching
Mock Arena banner and weekly podium cards.

* Touch-first controls, 2-column subject picker, 5-column question palette,
  sticky quiz Previous / Next dock and larger option rows.
* During an active exam the bottom tab bar slides away so the quiz controls get
  the full bottom edge; safe-area insets are respected on notched Android
  phones (`viewport-fit=cover`).
* Gate modals become bottom sheets on phones.
* `src/app/manifest.ts` + viewport metadata make the app installable on Android
  as a standalone PWA ("Add to Home screen"), with shortcuts to Mock and Weekly.

### Database

| Table | Purpose |
| --- | --- |
| `sessions` | In-flight quizzes/mocks: subject, the served answer key + option counts, and a `used` flag |
| `attempts` | Graded single-subject attempts (subject slug, score, total, time, nickname) |
| `mock_attempts` | Graded 4-subject mock attempts (total score, per-subject breakdown, week key, nickname) |
| `weekly_awards` | Weekly top-3 snapshot with points (30 / 20 / 10 per week) |
| `likes` | Per-subject like counter |
| `comments` | Comment wall |
| `app_cache` | Persistent LibSQL cache for subjects & questions |

### UTME Lab question API

Base URL: `https://api.jambmax.com/api/v1` (override with `UTMELAB_API_URL`).
Every question call is authenticated with the server-only `UTMELAB_API_KEY`
sent as `x-api-key`.

| Call | Used for |
| --- | --- |
| `GET /public/exams` | Subject grid, counts, names (no key) |
| `GET /questions?exam=JAMB&subject={slug}&verified=true&include_explanation=true&page=1&per_page=200` | Quiz questions + answer key |
| `GET /passages/{id}` | The reading stimulus a comprehension/cloze question is read against |

Notes:

* Only **verified** rows are served, so a learner never sees an unchecked answer.
* Questions with a `passage_id` are served **with their stimulus**: the
  passage is fetched separately and shown above the stem, both in the quiz and
  in the review screen. A question whose passage cannot be fetched is dropped
  rather than served as a stem the learner cannot read against.
* Passages are cached in memory (10 minutes per instance) and concurrent
  requests for the same id share one call, so a passage that serves five to
  nine questions costs one request.
* Figures arrive as zero-length `image` marks with an absolute https `url` and a
  `position` (`above`/`below`). They render as block figures around their stem
  or option, with `alt` preserved. A malformed image mark drops the question
  rather than showing a stem whose diagram is missing.
* Formulas use the bank's `\( … \)` delimiters (also `\[ … \]` and `$$ … $$`);
  stems and options render through KaTeX, with MathML for assistive tech. A
  lone `$` is left as text, so a price is never mistaken for math.
* `per_page` caps at 200. JAMB subjects are under that today, so a quiz costs one
  question call; if a subject grows past a page, a second random page widens the
  sample.
* The key is limited to 60 requests/minute. When the API answers `429`, starting a
  quiz shows a "busy, try again" message; subjects still render because that
  catalogue call is keyless.
* Requests resolve IPv4 first, falling back to IPv6. Node's default
  happy-eyeballs selection can time out on NAT64 networks that advertise IPv6
  addresses with no working route (`fetch failed`); the API serves fine over
  IPv4.
* The API is in MVP: response shapes can still change. All parsing lives in
  `src/lib/utmelab.ts`.

---

## Admin access

The admin dashboard at `/admin` is protected by `ADMIN_KEY` from the environment.

* `ADMIN_KEY` — Secret password string to view operations and statistics dashboard.
* The admin dashboard shows: total attempts recorded, live subjects, total likes, comments, cached question pools in database, and a table of the most practiced subjects with average scores.
* A traffic panel shows overall page views and unique visitors, today/7-day/30-day totals, a per-day breakdown for the last 30 days, and the busiest pages.
* A shares panel counts WhatsApp, Telegram and copied-link actions per subject, and a comments panel lists the latest comments from every subject.
* Page views and share clicks are written to the `page_views` and `shares` tables. The tables are created automatically on first use; run `npm run db:migrate` to add them ahead of time.

---

## Deployment notes

* Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to real Turso Cloud credentials.
* Run `npm run db:migrate` once when upgrading an existing database (this
  includes `003-mock-weekly.sql` for mock attempts and weekly awards), then
  `npm run db:push` and `npm run db:auth`.
* Set `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL`, `JWT_SECRET` and `UTMELAB_API_KEY`.
* The question API key is server-only. Do not prefix it with `NEXT_PUBLIC_`.
