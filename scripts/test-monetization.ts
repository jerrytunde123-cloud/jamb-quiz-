/**
 * Offline verification of the monetization domain logic against a throwaway
 * local SQLite database. Does not call Paystack or the question API.
 *
 * Usage:  npx tsx scripts/test-monetization.ts
 */
import { readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { splitStatements } from "./sql";

const dbFile = path.join(
  os.tmpdir(),
  `jamb-monetization-test-${process.pid}-${Date.now()}.db`
);
process.env.TURSO_DATABASE_URL = `file:${dbFile}`;
process.env.TURSO_AUTH_TOKEN = "";
delete process.env.PAYSTACK_SECRET_KEY;
delete process.env.PAYSTACK_TEST_MODE;
delete process.env.PAYSTACK_CUSTOMER_EMAIL;
delete process.env.PAYSTACK_CALLBACK_BASE_URL;
delete process.env.NEXT_PUBLIC_APP_URL;
delete process.env.RENDER_EXTERNAL_URL;

let failures = 0;

function check(condition: unknown, label: string) {
  if (condition) {
    console.log(`  ✓ ${label}`);
  } else {
    failures++;
    console.error(`  ✗ ${label}`);
  }
}

async function main() {
  const { run, query, queryOne } = await import("../src/lib/turso");
  const money = await import("../src/lib/monetization");
  const shared = await import("../src/lib/monetization-shared");
  const weekly = await import("../src/lib/weekly");
  const subjectWeekly = await import("../src/lib/subject-weekly");

  // Apply the real schema so tests catch SQL drift too.
  const schema = readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
  for (const statement of splitStatements(schema)) await run(statement);

  console.log("\nDate/timezone helpers");
  const utcNoon = new Date("2026-03-10T12:00:00Z");
  check(money.localDayKey(utcNoon, 0) === "2026-03-10", "UTC day key");
  check(
    money.localDayKey(new Date("2026-03-10T23:30:00Z"), -60) === "2026-03-11",
    "Lagos (UTC+1) rolls to next local day"
  );
  check(
    money.localDayKey(new Date("2026-03-10T02:30:00Z"), 240) === "2026-03-09",
    "New York (UTC-4) stays on previous local day"
  );
  check(
    money.nextLocalMidnightMs(utcNoon, -60) ===
      Date.parse("2026-03-10T23:00:00Z"),
    "Next local midnight for Lagos"
  );
  check(money.normalizeTzOffset("bad") === 0, "Clamps invalid tz offsets");
  check(money.normalizeTzOffset(9999) === 840, "Clamps extreme tz offsets");

  console.log("\nWelcome bonus + ledgers");
  const userA = "u_test_user_a";
  await money.ensureUser(userA, "Scholar One");
  await money.ensureUser(userA, "Scholar One");
  check(
    (await money.getWalletBalanceKobo(userA)) === shared.WELCOME_BONUS_KOBO,
    "New user gets exactly one ₦150 welcome bonus"
  );
  const txCountA = await queryOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM wallet_transactions WHERE user_id = ?`,
    [userA]
  );
  check(Number(txCountA?.n) === 1, "Welcome bonus recorded once in ledger");

  // Concurrent ensures must not double-credit.
  const userB = "u_test_user_b";
  await Promise.all([
    money.ensureUser(userB, "Scholar Two"),
    money.ensureUser(userB, "Scholar Two"),
    money.ensureUser(userB, "Scholar Two"),
  ]);
  check(
    (await money.getWalletBalanceKobo(userB)) === shared.WELCOME_BONUS_KOBO,
    "Concurrent signup still credits one welcome bonus"
  );

  const credit1 = await money.creditWallet(
    userA,
    5000,
    "topup",
    "manual:ref:1",
    "Test credit"
  );
  const credit2 = await money.creditWallet(
    userA,
    5000,
    "topup",
    "manual:ref:1",
    "Test credit"
  );
  check(credit1 && !credit2, "Duplicate ledger reference is idempotent");
  check(
    (await money.getWalletBalanceKobo(userA)) === 20_000,
    "Balance reflects single ₦50 credit"
  );

  const overspend = await money.debitWallet(
    userA,
    -99_999,
    "day_pass",
    "manual:overspend",
    "Too much"
  );
  check(!overspend, "Debit above balance is rejected");
  check(
    (await money.getWalletBalanceKobo(userA)) === 20_000,
    "Rejected debit leaves balance untouched"
  );

  console.log("\nFree trial + passes");
  const first = await money.reserveAccess(userA, { tzOffset: 0, kind: "quiz" });
  check(
    first.allowed && first.access === "free_trial" && Boolean(first.freeToken),
    "First quiz of the local day is a free trial"
  );
  const second = await money.reserveAccess(userA, {
    tzOffset: 0,
    kind: "mock",
  });
  check(
    !second.allowed && second.access === "payment_required",
    "Second start (mock) same day requires payment"
  );
  check(
    (await money.reserveAccess(userB, { tzOffset: 0, kind: "mock" })).allowed,
    "Another learner still has their own free trial"
  );

  await money.releaseFreeTrial(userA, first.dayKey, first.freeToken!);
  const retry = await money.reserveAccess(userA, { tzOffset: 0, kind: "mock" });
  check(
    retry.allowed && retry.access === "free_trial",
    "Releasing a failed start restores the free trial"
  );

  console.log("\nWallet purchase");
  const purchase = await money.purchasePlanWithWallet(userA, "day", 0);
  check(purchase.pass.kind === "day", "Day pass activated");
  check(
    (await money.getWalletBalanceKobo(userA)) === 10_000,
    "Day pass debits ₦100"
  );
  check(await money.hasActivePass(userA), "Day pass is active");
  const afterPass = await money.reserveAccess(userA, {
    tzOffset: 0,
    kind: "quiz",
  });
  check(
    afterPass.allowed && afterPass.access === "unlimited",
    "Active pass bypasses daily trial"
  );

  let alreadyUnlimited = false;
  try {
    await money.purchasePlanWithWallet(userA, "day", 0);
  } catch (err) {
    alreadyUnlimited =
      err instanceof money.PaymentError && err.code === "ALREADY_UNLIMITED";
  }
  check(alreadyUnlimited, "Buying another day pass while unlimited is blocked");

  // Spend the remaining ₦100 on a week pass -> insufficient funds.
  let insufficient = false;
  try {
    await money.purchasePlanWithWallet(userA, "week", 0);
  } catch (err) {
    insufficient =
      err instanceof money.PaymentError && err.code === "INSUFFICIENT_FUNDS";
  }
  check(insufficient, "Weekly plan beyond balance is rejected");
  check(
    (await money.getWalletBalanceKobo(userA)) === 10_000,
    "Failed purchase leaves balance untouched"
  );

  // Top up ₦1,000 so wallet holds ₦100 (day pass remainder) + ₦1,000.
  await money.creditWallet(userA, 100_000, "topup", "manual:ref:2", "Top up");
  const week1 = await money.purchasePlanWithWallet(userA, "week", 0);
  const beforeSecondWeek = week1.pass.expiresAt;
  const week2 = await money.purchasePlanWithWallet(userA, "week", 0);
  check(
    week2.pass.expiresAt > beforeSecondWeek,
    "Buying a weekly plan while active extends expiry"
  );
  check(
    (await money.getWalletBalanceKobo(userA)) === 10_000,
    "Two weekly plans debit ₦1,000 in total"
  );

  console.log("\nTest-mode Paystack checkout");
  check(
    money.getPaystackCustomerEmail() === "successacademy@gmail.com",
    "Paystack checkout uses the permanent Success Academy email"
  );
  process.env.PAYSTACK_CUSTOMER_EMAIL = "payments@successacademy.ng";
  check(
    money.getPaystackCustomerEmail() === "payments@successacademy.ng",
    "PAYSTACK_CUSTOMER_EMAIL overrides the default"
  );
  delete process.env.PAYSTACK_CUSTOMER_EMAIL;
  const initTopup = await money.initializePayment(
    userB,
    { purpose: "wallet_topup", amountKobo: 25_000, tzOffset: -60 },
    { origin: "http://localhost:3000" }
  );
  check(
    initTopup.mode === "test" &&
      initTopup.authorizationUrl === `/pay/${initTopup.reference}`,
    "Top-up creates a local test checkout"
  );
  const beforeSettle = await money.getWalletBalanceKobo(userB);
  const settled = await money.verifyAndSettlePayment(initTopup.reference);
  check(
    !settled.ok && settled.reason === "pending_test_payment",
    "Test payment cannot settle without completing the test checkout"
  );
  const completed = await money.completeTestPayment(initTopup.reference);
  check(completed.ok && !completed.alreadySettled, "Test top-up completes");
  check(
    (await money.getWalletBalanceKobo(userB)) === beforeSettle + 25_000,
    "Completed test top-up credits wallet exactly once"
  );
  const completedAgain = await money.completeTestPayment(initTopup.reference);
  check(
    completedAgain.ok && Boolean(completedAgain.alreadySettled),
    "Repeated test completion is idempotent"
  );
  check(
    (await money.getWalletBalanceKobo(userB)) === beforeSettle + 25_000,
    "Duplicate top-up does not double-credit"
  );
  const verifiedAfter = await money.verifyAndSettlePayment(initTopup.reference);
  check(verifiedAfter.ok && Boolean(verifiedAfter.alreadySettled), "Callback verification sees settled payment");

  const initPlan = await money.initializePayment(
    userB,
    { purpose: "monthly_plan", tzOffset: -60 },
    { origin: "http://localhost:3000" }
  );
  check(initPlan.amountKobo === 150_000, "Monthly plan is ₦1,500");
  await money.completeTestPayment(initPlan.reference);
  const passB = await money.getActivePass(userB);
  check(passB?.kind === "month", "Test monthly payment activates a monthly pass");
  check(
    Boolean(await money.getActivePass(userB)),
    "Monthly pass is active for learner B"
  );

  // Invalid inputs.
  let badAmount = false;
  try {
    await money.initializePayment(
      userA,
      { purpose: "wallet_topup", amountKobo: 5000 },
      { origin: "http://localhost:3000" }
    );
  } catch (err) {
    badAmount = err instanceof money.PaymentError && err.code === "INVALID_AMOUNT";
  }
  check(badAmount, "Top-up below ₦100 is rejected");

  // Account profile shape.
  const profile = await money.getAccountProfile(userB, {
    tzOffset: -60,
    nickname: "Scholar Two",
  });
  check(profile.unlimited && profile.activePass?.kind === "month", "Profile reports unlimited monthly access");
  check(profile.balanceKobo === 40_000, "Profile reports wallet balance");
  check(profile.paymentProvider.testMode, "Profile reports test mode");
  check(
    profile.transactions.some((t) => t.type === "welcome_bonus") &&
      profile.transactions.some((t) => t.type === "topup"),
    "Profile exposes transaction history"
  );

  console.log("\nWeekly ranking wallet rewards");
  // Two completed weeks of awards; winners should be paid once each.
  const completedWeek = "2026-03-02";
  const currentWeek = weekly.getWeekKey();
  check(completedWeek < currentWeek, "Fixture week is in the past");
  const winner3 = "u_test_user_c";
  await money.ensureUser(winner3, "Third Place");
  // Winner 1 is userA's best mock; winner 2 is userB; winner 3 falls back to nickname.
  await run(
    `INSERT INTO mock_attempts (nickname, user_id, score, total, time_taken, subjects, week_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["Scholar One", userA, 58, 60, 900, "[]", completedWeek]
  );
  await run(
    `INSERT INTO mock_attempts (nickname, user_id, score, total, time_taken, subjects, week_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["Scholar Two", userB, 55, 60, 950, "[]", completedWeek]
  );
  await run(
    `INSERT INTO mock_attempts (nickname, user_id, score, total, time_taken, subjects, week_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["Third Place", null, 50, 60, 1000, "[]", completedWeek]
  );
  await run(
    `INSERT INTO weekly_awards (week_key, rank, nickname, nickname_key, score, total, points)
     VALUES (?, 1, ?, ?, 58, 60, 30), (?, 2, ?, ?, 55, 60, 20), (?, 3, ?, ?, 50, 60, 10)`,
    [
      completedWeek,
      "Scholar One",
      "scholar one",
      completedWeek,
      "Scholar Two",
      "scholar two",
      completedWeek,
      "Third Place",
      "third place",
    ]
  );
  const balanceABefore = await money.getWalletBalanceKobo(userA);
  const balanceBBefore = await money.getWalletBalanceKobo(userB);
  const balanceCBefore = await money.getWalletBalanceKobo(winner3);
  const payout1 = await money.processPendingWeeklyRewards();
  check(payout1.paid === 3, "Pays all three weekly rewards");
  check(
    (await money.getWalletBalanceKobo(userA)) === balanceABefore + 30_000,
    "1st place gets ₦300"
  );
  check(
    (await money.getWalletBalanceKobo(userB)) === balanceBBefore + 20_000,
    "2nd place gets ₦200"
  );
  check(
    (await money.getWalletBalanceKobo(winner3)) === balanceCBefore + 10_000,
    "3rd place nickname fallback gets ₦100"
  );
  const payout2 = await money.processPendingWeeklyRewards();
  check(payout2.paid === 0, "Second run pays nothing again");
  check(
    (await money.getWalletBalanceKobo(userA)) === balanceABefore + 30_000,
    "1st place balance unchanged on retry"
  );
  const payouts = await query<{ rank: number }>(
    `SELECT rank FROM weekly_reward_payouts WHERE week_key = ? ORDER BY rank`,
    [completedWeek]
  );
  check(payouts.length === 3, "Payout ledger rows recorded for each rank");
  // Current week awards must never be paid early.
  await run(
    `INSERT INTO weekly_awards (week_key, rank, nickname, nickname_key, score, total, points)
     VALUES (?, 1, 'Current Leader', 'current leader', 60, 60, 30)`,
    [currentWeek]
  );
  const payout3 = await money.processPendingWeeklyRewards();
  check(payout3.paid === 0, "Current (unfinished) week is not paid out");

  console.log("\nAll-subject weekly ranking wallet rewards");
  const subjectWeek = "2026-03-09";
  check(subjectWeek < currentWeek, "Subject fixture week is in the past");
  const userD = "u_test_user_d";
  const userE = "u_test_user_e";
  const userF = "u_test_user_f";
  await money.ensureUser(userD, "Fourth Place");
  await money.ensureUser(userE, "Fifth Place");
  await money.ensureUser(userF, "Sixth Place");
  const attemptRows: Array<[string, string, string, number, number, number]> = [
    ["Scholar One", userA, "use-of-english", 14, 15, 200],
    ["Scholar One", userA, "mathematics", 10, 15, 100],
    ["Scholar Two", userB, "mathematics", 14, 15, 150],
    ["Third Place", winner3, "physics", 13, 15, 300],
    ["Fourth Place", userD, "chemistry", 12, 15, 320],
    ["Fifth Place", userE, "biology", 11, 15, 340],
    ["Sixth Place", userF, "government", 10, 15, 360],
  ];
  for (const [nick, uid, subject, score, total, time] of attemptRows) {
    await run(
      `INSERT INTO attempts (subject, score, total, time_taken, nickname, user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [subject, score, total, time, nick, uid, `${subjectWeek} 10:00:00`]
    );
  }
  const subjectStandings =
    await subjectWeekly.refreshSubjectWeeklyAwards(subjectWeek);
  check(subjectStandings.length === 6, "All-subject week ranks all six players");
  check(
    subjectStandings[0].nickname === "Scholar Two" &&
      subjectStandings[0].subject === "mathematics",
    "Faster tied percentage ranks first on the all-subject board"
  );
  check(
    subjectStandings[1].nickname === "Scholar One" &&
      subjectStandings[1].subject === "use-of-english" &&
      subjectStandings[1].score === 14,
    "Learner's best subject attempt of the week counts once"
  );
  check(
    subjectStandings.slice(0, 5).map((row) => row.rewardKobo).join(",") ===
      "10000,10000,10000,5000,5000",
    "All-subject rewards are ₦100 x3 and ₦50 x2"
  );
  check(
    subjectStandings[5].rewardKobo === 0,
    "Sixth place gets no all-subject reward"
  );
  const subjectBalanceA = await money.getWalletBalanceKobo(userA);
  const subjectBalanceB = await money.getWalletBalanceKobo(userB);
  const subjectBalanceC = await money.getWalletBalanceKobo(winner3);
  const subjectBalanceD = await money.getWalletBalanceKobo(userD);
  const subjectBalanceE = await money.getWalletBalanceKobo(userE);
  const subjectBalanceF = await money.getWalletBalanceKobo(userF);
  const subjectPayout1 = await money.processPendingSubjectWeeklyRewards();
  check(subjectPayout1.paid === 5, "Pays all five all-subject weekly rewards");
  check(
    (await money.getWalletBalanceKobo(userA)) === subjectBalanceA + 10_000 &&
      (await money.getWalletBalanceKobo(userB)) === subjectBalanceB + 10_000 &&
      (await money.getWalletBalanceKobo(winner3)) === subjectBalanceC + 10_000,
    "All-subject 1st–3rd each get ₦100"
  );
  check(
    (await money.getWalletBalanceKobo(userD)) === subjectBalanceD + 5_000 &&
      (await money.getWalletBalanceKobo(userE)) === subjectBalanceE + 5_000,
    "All-subject 4th–5th each get ₦50"
  );
  check(
    (await money.getWalletBalanceKobo(userF)) === subjectBalanceF,
    "All-subject 6th place wallet is unchanged"
  );
  const subjectPayout2 = await money.processPendingSubjectWeeklyRewards();
  check(subjectPayout2.paid === 0, "Second all-subject payout run pays nothing");
  const subjectPayouts = await query<{ rank: number; amount_kobo: number }>(
    `SELECT rank, amount_kobo FROM subject_weekly_reward_payouts
      WHERE week_key = ? ORDER BY rank`,
    [subjectWeek]
  );
  check(
    subjectPayouts.length === 5 &&
      subjectPayouts[0].amount_kobo === 10_000 &&
      subjectPayouts[4].amount_kobo === 5_000,
    "All-subject payout ledger records five ranked rewards"
  );
  await run(
    `INSERT INTO subject_weekly_awards
       (week_key, rank, nickname, nickname_key, subject, score, total, time_taken, reward_kobo)
     VALUES (?, 1, 'Current Subject Leader', 'current subject leader',
             'use-of-english', 15, 15, 100, 10000)`,
    [currentWeek]
  );
  const subjectPayout3 = await money.processPendingSubjectWeeklyRewards();
  check(
    subjectPayout3.paid === 0,
    "Current (unfinished) all-subject week is not paid out"
  );

  // Webhook signature check.
  const secret = "sk_test_dummy";
  const body = JSON.stringify({ event: "charge.success", data: { reference: "x" } });
  const { createHmac } = await import("node:crypto");
  const sig = createHmac("sha512", secret).update(body).digest("hex");
  check(money.isValidPaystackSignature(body, sig, secret), "Valid webhook signature accepted");
  check(!money.isValidPaystackSignature(body, "deadbeef", secret), "Invalid webhook signature rejected");
  const { getPublicBaseUrl } = await import("../src/lib/public-url");
  const renderProxyRequest = new Request(
    "http://localhost:10000/api/payments/initialize",
    {
      headers: {
        host: "localhost:10000",
        "x-forwarded-host": "success-academy.onrender.com",
        "x-forwarded-proto": "https",
      },
    }
  );
  check(
    getPublicBaseUrl(renderProxyRequest) ===
      "https://success-academy.onrender.com",
    "Render proxy headers beat the internal localhost origin"
  );
  process.env.RENDER_EXTERNAL_URL = "https://success-academy.onrender.com/";
  check(
    getPublicBaseUrl(renderProxyRequest) ===
      "https://success-academy.onrender.com",
    "RENDER_EXTERNAL_URL is used automatically when no explicit URL is set"
  );
  process.env.PAYSTACK_CALLBACK_BASE_URL = "https://quiz.example.com/";
  check(
    getPublicBaseUrl(renderProxyRequest) === "https://quiz.example.com",
    "PAYSTACK_CALLBACK_BASE_URL overrides automatic origins"
  );
  delete process.env.PAYSTACK_CALLBACK_BASE_URL;

  process.env.PAYSTACK_SECRET_KEY = "sk_test_dummy";
  const paystackBodies: Record<string, unknown>[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_input, init) => {
    paystackBodies.push(JSON.parse(String(init?.body || "{}")));
    return new Response(
      JSON.stringify({
        status: true,
        data: {
          authorization_url: "https://checkout.paystack.com/test",
          access_code: "test",
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;
  try {
    const renderInit = await money.initializePayment(
      userB,
      { purpose: "wallet_topup", amountKobo: 20_000, tzOffset: -60 },
      { origin: "https://localhost:10000" }
    );
    check(
      renderInit.mode === "paystack" &&
        renderInit.authorizationUrl === "https://checkout.paystack.com/test",
      "Real Paystack checkout starts with a server-side key"
    );
    check(
      paystackBodies[0]?.callback_url ===
        `https://success-academy.onrender.com/api/payments/callback?reference=${encodeURIComponent(
          renderInit.reference
        )}`,
      "Paystack initialize sends the public Render callback URL"
    );
    check(
      paystackBodies[0]?.email === "successacademy@gmail.com",
      "Real Paystack checkout uses the permanent academy email"
    );
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.RENDER_EXTERNAL_URL;
    delete process.env.PAYSTACK_CALLBACK_BASE_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
  }

  check(
    shared.formatNaira(15_000) === "₦150" && shared.formatSignedNaira(-10_000) === "-₦100",
    "Naira formatting"
  );

  console.log(
    failures === 0
      ? "\nAll monetization checks passed."
      : `\n${failures} check(s) failed.`
  );
  if (failures > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      try {
        rmSync(`${dbFile}${suffix}`, { force: true });
      } catch {
        /* ignore cleanup errors */
      }
    }
  });
