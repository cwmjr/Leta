import { createClient } from "@/lib/supabase/server";

export async function POST() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  // A path alone, so people stay on the address they came from. The request's own URL can name another one.
  return new Response(null, { status: 303, headers: { Location: "/login" } });
}
