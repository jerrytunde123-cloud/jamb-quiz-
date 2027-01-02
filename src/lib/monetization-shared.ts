/**
 * Client-safe monetization constants, types and formatting helpers.
 *
 * Keep this file free of server-only imports so both server routes and client
 * components can share the same prices, labels and payload shapes.
 */

export type PlanKind = "day" | "week" | "month";

export type PaymentPurpose =
  | "wallet_topup"
  | "day_pass"
  | "weekly_plan"
  | "monthly_plan";

/** Prices in kobo (Paystack's smallest unit; ₦1 = 100 kobo). */
export const PLAN_PRICE_KOBO: Record<PlanKind, number> = {
  day: 10_000, // ₦100
  week: 50_000, // ₦500
  month: 150_000, // ₦1,500
};

export const WELCOME_BONUS_KOBO = 15_000; // ₦150 for every new learner

/** Weekly mock ranking wallet prizes: 1st ₦300, 2nd ₦200, 3rd ₦100. */
export const WEEKLY_WALLET_REWARDS_KOBO = [30_000, 20_000, 10_000] as const;

/**
 * All-subject weekly ranking wallet prizes:
 * 1st–3rd ₦100 each, 4th–5th ₦50 each.
 */
export const SUBJECT_WEEKLY_WALLET_REWARDS_KOBO = [
  10_000, 10_000, 10_000, 5_000, 5_000,
] as const;

export const TOPUP_MIN_KOBO = 10_000; // ₦100
export const TOPUP_MAX_KOBO = 100_000_000; // ₦1,000,000
export const TOPUP_PRESET_NAIRA = [100, 200, 500, 1000, 2000] as const;

export const PLAN_META: Record<
  PlanKind,
  { label: string; description: string; short: string; badge?: string }
> = {
  day: {
    label: "Day Pass",
    description: "Unlimited subject quizzes and mock exams until the next local midnight.",
    short: "Until next local day",
    badge: "Unlock today",
  },
  week: {
    label: "Weekly Plan",
    description: "7 full days of unlimited subject quizzes and mock exams.",
    short: "7 days unlimited",
  },
  month: {
    label: "Monthly Plan",
    description: "30 full days of unlimited subject quizzes and mock exams.",
    short: "30 days unlimited",
    badge: "Best value",
  },
};

export const PLAN_DURATION_DAYS: Record<PlanKind, number> = {
  day: 0, // expires at the next local midnight
  week: 7,
  month: 30,
};

export const PLAN_ORDER: PlanKind[] = ["day", "week", "month"];

export const PAYMENT_PURPOSES: PaymentPurpose[] = [
  "wallet_topup",
  "day_pass",
  "weekly_plan",
  "monthly_plan",
];

export function isPlanKind(value: unknown): value is PlanKind {
  return value === "day" || value === "week" || value === "month";
}

export function isPaymentPurpose(value: unknown): value is PaymentPurpose {
  return (
    value === "wallet_topup" ||
    value === "day_pass" ||
    value === "weekly_plan" ||
    value === "monthly_plan"
  );
}

export function purposeForPlan(plan: PlanKind): PaymentPurpose {
  if (plan === "day") return "day_pass";
  if (plan === "week") return "weekly_plan";
  return "monthly_plan";
}

export function planForPurpose(purpose: PaymentPurpose): PlanKind | null {
  if (purpose === "day_pass") return "day";
  if (purpose === "weekly_plan") return "week";
  if (purpose === "monthly_plan") return "month";
  return null;
}

export function paymentPurposeLabel(purpose: PaymentPurpose | string): string {
  switch (purpose) {
    case "wallet_topup":
      return "Wallet top-up";
    case "day_pass":
      return "Day Pass";
    case "weekly_plan":
      return "Weekly Plan";
    case "monthly_plan":
      return "Monthly Plan";
    default:
      return "Payment";
  }
}

/** Format kobo as naira, e.g. 15000 -> "₦150", 15550 -> "₦155.50". */
export function formatNaira(kobo: number): string {
  const safe = Number.isFinite(kobo) ? Math.round(kobo) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const naira = abs / 100;
  const hasFraction = abs % 100 !== 0;
  const formatted = naira.toLocaleString("en-NG", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${negative ? "-" : ""}₦${formatted}`;
}

/** Format a signed ledger amount, e.g. +₦150 / -₦100. */
export function formatSignedNaira(kobo: number): string {
  if (kobo > 0) return `+${formatNaira(kobo)}`;
  if (kobo < 0) return `-${formatNaira(Math.abs(kobo))}`;
  return formatNaira(0);
}

/** Format a UTC millisecond timestamp in the viewer's local time. */
export function formatLocalDateTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

/** Parse SQLite `datetime('now')` (UTC without a Z) into a local label. */
export function formatDbDateTime(value: string): string {
  const raw = (value || "").trim();
  if (!raw) return "";
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(" ", "T")}Z`
    : raw;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return raw;
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export interface AccountPass {
  kind: PlanKind;
  label: string;
  expiresAt: number;
  startsAt: number;
  source: string;
}

export interface AccountTransaction {
  id: number;
  amountKobo: number;
  type: string;
  reference: string;
  description: string;
  createdAt: string;
}

export interface AccountProfile {
  userId: string;
  nickname: string;
  balanceKobo: number;
  dayKey: string;
  unlimited: boolean;
  activePass: AccountPass | null;
  freeTrialAvailable: boolean;
  freeTrialUsed: boolean;
  pricesKobo: Record<PlanKind, number>;
  welcomeBonusKobo: number;
  weeklyRewardsKobo: number[];
  paymentProvider: {
    paystackConfigured: boolean;
    testMode: boolean;
  };
  transactions: AccountTransaction[];
  serverNow: number;
}
