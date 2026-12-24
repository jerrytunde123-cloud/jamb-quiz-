import { NextResponse } from "next/server";
import { createMockQuiz } from "@/lib/quiz";
import { UtmeLabError } from "@/lib/utmelab";

export const dynamic = "force-dynamic";

/**
 * POST /api/mock/start
 * Body: { subjects: string[] } — exactly 4 slugs, one of which must be
 * Use of English. Returns 60 public questions grouped into 4 sections.
 */
export async function POST(req: Request) {
  let body: { subjects?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const subjects = Array.isArray(body.subjects)
    ? body.subjects.map((slug) => String(slug))
    : [];

  try {
    const quiz = await createMockQuiz(subjects);
    if ("error" in quiz) {
      return NextResponse.json({ error: quiz.error }, { status: 400 });
    }
    return NextResponse.json(quiz);
  } catch (err) {
    console.error(
      "[mock] could not start exam:",
      err instanceof Error ? err.message : err
    );
    const status = err instanceof UtmeLabError && err.status === 429 ? 429 : 503;
    return NextResponse.json(
      {
        error:
          status === 429
            ? "The question bank is busy right now. Try again in a moment."
            : "The question bank is unavailable right now. Try again shortly.",
      },
      { status }
    );
  }
}
