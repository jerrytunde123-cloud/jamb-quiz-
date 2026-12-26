import { NextResponse } from "next/server";
import { createMockQuiz } from "@/lib/quiz";
import { UtmeLabError } from "@/lib/utmelab";
import {
  normalizeTzOffset,
  releaseFreeTrial,
  reserveAccess,
} from "@/lib/monetization";
import { resolveRequestUserId, withUserCookie } from "@/lib/request-user";

export const dynamic = "force-dynamic";

/**
 * POST /api/mock/start
 * Body: { subjects: string[], tzOffset?: number } — exactly 4 slugs, one of
 * which must be Use of English. Returns 60 public questions grouped into 4
 * sections.
 *
 * Access: active pass => unlimited; otherwise the learner's one free trial for
 * their local day is consumed. A second start that day returns 402.
 */
export async function POST(req: Request) {
  let body: { subjects?: unknown; tzOffset?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { userId } = await resolveRequestUserId();
  const subjects = Array.isArray(body.subjects)
    ? body.subjects.map((slug) => String(slug))
    : [];
  const tzOffset = normalizeTzOffset(body.tzOffset);

  let reservation;
  try {
    reservation = await reserveAccess(userId, { tzOffset, kind: "mock" });
  } catch (err) {
    console.error(
      "[access] could not check mock access:",
      err instanceof Error ? err.message : err
    );
    return withUserCookie(
      NextResponse.json(
        { error: "Could not verify your access right now. Please try again." },
        { status: 503 }
      ),
      userId
    );
  }

  if (!reservation.allowed) {
    return withUserCookie(
      NextResponse.json(
        {
          error:
            "You've used today's free trial. Unlock unlimited access to continue.",
          code: "PAYMENT_REQUIRED",
          dayKey: reservation.dayKey,
        },
        { status: 402 }
      ),
      userId
    );
  }

  const releaseIfFree = async () => {
    if (reservation.freeToken) {
      try {
        await releaseFreeTrial(userId, reservation.dayKey, reservation.freeToken);
      } catch (err) {
        console.warn(
          "[access] could not release free trial:",
          err instanceof Error ? err.message : err
        );
      }
    }
  };

  try {
    const quiz = await createMockQuiz(subjects);
    if ("error" in quiz) {
      await releaseIfFree();
      return withUserCookie(
        NextResponse.json({ error: quiz.error }, { status: 400 }),
        userId
      );
    }
    return withUserCookie(NextResponse.json(quiz), userId);
  } catch (err) {
    await releaseIfFree();
    console.error(
      "[mock] could not start exam:",
      err instanceof Error ? err.message : err
    );
    const status = err instanceof UtmeLabError && err.status === 429 ? 429 : 503;
    return withUserCookie(
      NextResponse.json(
        {
          error:
            status === 429
              ? "The question bank is busy right now. Try again in a moment."
              : "The question bank is unavailable right now. Try again shortly.",
        },
        { status }
      ),
      userId
    );
  }
}
