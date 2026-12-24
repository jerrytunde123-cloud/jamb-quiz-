import { NextResponse } from "next/server";
import { getWeeklyRanking } from "@/lib/weekly";

export const dynamic = "force-dynamic";

/** GET /api/weekly?nickname=Scholar01&limit=50 — this week's mock ranking. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const nickname = url.searchParams.get("nickname") ?? undefined;
  const requestedLimit = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(requestedLimit) ? requestedLimit : 50;
  return NextResponse.json(await getWeeklyRanking({ nickname, limit }));
}
