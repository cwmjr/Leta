import { createHash, timingSafeEqual } from "node:crypto";
import { recheckOutdated } from "@/lib/compliance/recheck";

export const maxDuration = 300;

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Once a day (vercel.json): checks published lessons and scenarios again whose sources changed, if nobody has.
 * Vercel sends CRON_SECRET with it.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET isn't set" }, { status: 503 });
  const given = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return Response.json({ error: "Not allowed" }, { status: 401 });
  return Response.json(await recheckOutdated({ timeLimitMs: 290_000 }));
}
