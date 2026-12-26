import { NextResponse } from "next/server";
import { submitMockQuiz } from "@/lib/quiz";
import {
  processPendingWeeklyRewards,
  syncUserNickname,
} from "@/lib/monetization";
import { resolveRequestUserId, withUserCookie } from "@/lib/request-user";

export const dynamic = "force-dynamic";

/** POST /api/mock/submit — grade a 4-subject mock attempt server-side. */
export async function POST(req: Request) {
  let body: {
    quizId?: string;
    answers?: Record<string, number>;
    nickname?: string;
    timeTaken?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { userId } = await resolveRequestUserId();
  const result = await submitMockQuiz({
    quizId: body.quizId ?? "",
    answers: body.answers ?? {},
    nickname: body.nickname,
    timeTaken: body.timeTaken,
    userId,
  });

  if ("error" in result) {
    return withUserCookie(
      NextResponse.json({ error: result.error }, { status: 400 }),
      userId
    );
  }

  try {
    await syncUserNickname(userId, body.nickname);
    // When the first mock of a new week lands, pay last week's top 3 wallets
    // (idempotent; also retried whenever the account/weekly pages are loaded).
    await processPendingWeeklyRewards();
  } catch (err) {
    console.warn(
      "[rewards] post-submit processing failed:",
      err instanceof Error ? err.message : err
    );
  }

  return withUserCookie(NextResponse.json(result), userId);
}
