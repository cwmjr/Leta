import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseSecretKey, supabaseUrl } from "@/lib/env";

/**
 * Secret-key client. It BYPASSES row-level security, so use it only for things the user's own
 * client cannot do (auth admin calls such as invites, writing audit/usage rows, and checking lesson
 * answers in src/lib/learn/grading.ts) and only after the caller's permissions have been checked with
 * requireMembership / requirePlatformAdmin, or with getShared for a public link. Always filter by agency.
 */
export function createAdminClient() {
  return createClient(supabaseUrl(), supabaseSecretKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
