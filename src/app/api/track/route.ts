import { NextResponse } from "next/server";
import { recordPageView, recordShare } from "@/lib/analytics";

export const dynamic = "force-dynamic";

interface TrackBody {
  type?: string;
  path?: string;
  referrer?: string;
  visitorId?: string;
  sessionId?: string;
  platform?: string;
  subject?: string;
  kind?: string;
  message?: string;
}

/**
 * Public analytics beacon. It intentionally records only what the dashboard
 * displays and always answers 200 so a blocked/failed write never shows an
 * error to a visitor.
 */
export async function POST(req: Request) {
  let body: TrackBody;
  try {
    body = (await req.json()) as TrackBody;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  if (body?.type === "share") {
    await recordShare({
      platform: String(body.platform || "whatsapp"),
      subject: String(body.subject || ""),
      kind: String(body.kind || "subject"),
      message: String(body.message || ""),
      visitorId: String(body.visitorId || ""),
    });
    return NextResponse.json({ ok: true });
  }

  const path = String(body?.path || "");
  if (!path) return NextResponse.json({ ok: true, skipped: true });

  await recordPageView({
    path,
    referrer: String(body.referrer || req.headers.get("referer") || ""),
    visitorId: String(body.visitorId || ""),
    sessionId: String(body.sessionId || ""),
    userAgent: req.headers.get("user-agent") || "",
  });

  return NextResponse.json({ ok: true });
}
