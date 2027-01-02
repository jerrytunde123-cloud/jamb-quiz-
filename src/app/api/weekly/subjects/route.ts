import { NextResponse } from "next/server";
import { getSubjectWeeklyRanking } from "@/lib/subject-weekly";

export const dynamic = "force-dynamic";

/** GET /api/weekly/subjects?nickname=Scholar01&limit=50 — all-subject weekly board. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const nickname = url.searchParams.get("nickname");
  const parsedLimit = Number(url.searchParams.get("limit"));
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50;
  return NextResponse.json(
    await getSubjectWeeklyRanking({ nickname, limit })
  );
}
