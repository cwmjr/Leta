import { createHash, timingSafeEqual } from "node:crypto";
import { sendDailyNotices } from "@/lib/notices/send";

export const maxDuration = 300;

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Once a day (vercel.json): emails each reviewer the tests waiting for them, and on Mondays each admin a summary.
 * Vercel sends CRON_SECRET with it. In development, ?at=2026-12-07T13:00:00Z runs it as of that time.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET isn't set" }, { status: 503 });
  const given = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return Response.json({ error: "Not allowed" }, { status: 401 });
  const at = process.env.NODE_ENV === "development" ? Date.parse(new URL(request.url).searchParams.get("at") ?? "") : NaN;
  return Response.json(await sendDailyNotices(Number.isNaN(at) ? Date.now() : at));
}
