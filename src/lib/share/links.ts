import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ShareLinkRow } from "./types";

/** Every public link with its numbers, newest first. Empty for anyone who isn't a platform admin. */
export async function listShareLinks(): Promise<ShareLinkRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("share_links_overview");
  if (error) throw new Error(`Couldn't load the public links: ${error.message}`);
  return (data ?? []) as ShareLinkRow[];
}
