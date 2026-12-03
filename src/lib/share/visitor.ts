import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { supabaseSecretKey } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { networkOf } from "./network";
import type { ShareEventKind } from "./types";

const COOKIE = "leta_visitor";

const hash = (value: string) => createHmac("sha256", createHmac("sha256", supabaseSecretKey()).update("leta public links").digest()).update(value).digest("hex").slice(0, 32);

/**
 * Who a visitor is, for counting and limits, without knowing who they are: hashes of a random cookie and of
 * their network's address. The network's hash includes the date, so it's different tomorrow. Sets the
 * cookie, so it only works in Server Actions.
 */
async function visitor(): Promise<{ visitorHash: string; networkHash: string }> {
  const jar = await cookies();
  let id = jar.get(COOKIE)?.value;
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
    id = randomUUID();
    jar.set(COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/share", maxAge: 60 * 60 * 24 * 30 });
  }
  const from = await headers();
  const address = from.get("x-real-ip") ?? from.get("x-forwarded-for")?.split(",")[0] ?? "";
  return { visitorHash: hash(`visitor ${id}`), networkHash: hash(`network ${new Date().toISOString().slice(0, 10)} ${networkOf(address)}`) };
}

/** Records what a visitor is about to do with a link, and says whether they may. */
export async function recordShareEvent(token: string, lessonId: string | null, kind: ShareEventKind): Promise<"ok" | "limit" | "off" | "gone"> {
  const { visitorHash, networkHash } = await visitor();
  const { data, error } = await createAdminClient().rpc("record_share_event", {
    p_token: token,
    p_lesson_id: lessonId,
    p_kind: kind,
    p_visitor_hash: visitorHash,
    p_network_hash: networkHash,
  });
  if (error) throw new Error(`Couldn't record the visit: ${error.message}`);
  return data as "ok" | "limit" | "off" | "gone";
}
