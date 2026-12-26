import { NextResponse } from "next/server";
import { createQuiz, resolveSubject } from "@/lib/quiz";
import { UtmeLabError } from "@/lib/utmelab";
import {
  normalizeTzOffset,
  releaseFreeTrial,
  reserveAccess,
} from "@/lib/monetization";
import { resolveRequestUserId, withUserCookie } from "@/lib/request-user";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ subject: string }> }
) {
  const { subject: slug } = await params;
  const { userId } = await resolveRequestUserId();
  const url = new URL(req.url);
  const tzOffset = normalizeTzOffset(url.searchParams.get("tzOffset"));

  const subject = await resolveSubject(slug);
  if (!subject) {
    return withUserCookie(
      NextResponse.json({ error: "No questions for this subject" }, { status: 404 }),
      userId
    );
  }

  // One free trial per learner per local day; active passes are unlimited.
  let reservation;
  try {
    reservation = await reserveAccess(userId, { tzOffset, kind: "quiz" });
  } catch (err) {
    console.error(
      "[access] could not check quiz access:",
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
    const quiz = await createQuiz(subject);
    if (!quiz) {
      await releaseIfFree();
      return withUserCookie(
        NextResponse.json(
          { error: "No questions for this subject" },
          { status: 404 }
        ),
        userId
      );
    }
    return withUserCookie(NextResponse.json(quiz), userId);
  } catch (err) {
    await releaseIfFree();
    console.error(
      "[quiz] could not fetch questions:",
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
