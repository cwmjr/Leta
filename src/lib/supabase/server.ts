import "server-only";
import { cookies } from "next/headers";
import { io } from "next/cache";
import { createServerClient } from "@supabase/ssr";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Runs as the signed-in user, so every query is subject to row-level security.
 */
export async function createClient() {
  // Supabase compares the session token's expiry with the clock on every call, which Next.js
  // forbids while prerendering (including runtime prefetches made with the user's cookies).
  // io() suspends those prerenders, so reads through this client happen at request time; during
  // a request, and in Server Actions and Route Handlers, it resolves immediately.
  await io();
  const cookieStore = await cookies();

  return createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy refreshes the
          // session on every request, so this is safe to ignore.
        }
      },
    },
  });
}
