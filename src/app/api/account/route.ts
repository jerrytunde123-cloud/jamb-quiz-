import { NextResponse } from "next/server";
import { getAccountProfile, normalizeTzOffset } from "@/lib/monetization";
import { resolveRequestUserId, withUserCookie } from "@/lib/request-user";

export const dynamic = "force-dynamic";

/**
 * GET /api/account?tzOffset=-60&nickname=Scholar01
 *
 * Resolves the browser's anonymous learner (creating it with the ₦150 welcome
 * bonus on first contact), processes completed-week ranking rewards and
 * returns wallet balance, active pass, daily free-trial status and recent
 * transactions.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const tzOffset = normalizeTzOffset(url.searchParams.get("tzOffset"));
  const nickname = url.searchParams.get("nickname") ?? "";
  const { userId } = await resolveRequestUserId();

  try {
    const profile = await getAccountProfile(userId, { tzOffset, nickname });
    return withUserCookie(NextResponse.json(profile), userId);
  } catch (err) {
    console.error(
      "[account] could not load profile:",
      err instanceof Error ? err.message : err
    );
    const res = NextResponse.json(
      { error: "Your wallet is temporarily unavailable. Please try again." },
      { status: 503 }
    );
    return withUserCookie(res, userId);
  }
}
