import { NextResponse } from "next/server";
import { submitQuiz } from "@/lib/quiz";
import {
  processPendingSubjectWeeklyRewards,
  syncUserNickname,
} from "@/lib/monetization";
import { resolveRequestUserId, withUserCookie } from "@/lib/request-user";

export const dynamic = "force-dynamic";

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
  const result = await submitQuiz({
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
    // Idempotently pay any completed all-subject week's top-five wallets.
    await processPendingSubjectWeeklyRewards();
  } catch (err) {
    console.warn(
      "[rewards] subject weekly post-submit processing failed:",
      err instanceof Error ? err.message : err
    );
  }
  return withUserCookie(NextResponse.json(result), userId);
}
