// Makes someone a LETA platform admin. Run once per environment:
//
//   npm run bootstrap:admin -- --email you@example.com --name "Your Name"
//
// If the email has no LETA login yet, Supabase sends them an invitation to set a password.
// Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.

import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";

const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string", default: "" } },
});
const email = values.email?.trim().toLowerCase();
if (!email) {
  console.error('Usage: npm run bootstrap:admin -- --email you@example.com --name "Your Name"');
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !secret) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local first.");
  process.exit(1);
}
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

const admin = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } });

const { data: profile } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
let userId: string | undefined = profile?.id;

if (!userId) {
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: values.name },
    redirectTo: `${siteUrl}/account/set-password`,
  });
  if (error || !data.user) {
    console.error("Couldn't invite that email:", error?.message);
    process.exit(1);
  }
  userId = data.user.id;
  console.log(`Invitation sent to ${email}.`);
}

const { error } = await admin.from("platform_admins").upsert({ user_id: userId });
if (error) {
  console.error("Couldn't grant platform admin:", error.message);
  process.exit(1);
}
await admin.from("audit_events").insert({
  agency_id: null,
  actor_id: null,
  action: "platform_admin.granted",
  target_type: "user",
  target_id: userId,
  details: { via: "bootstrap script" },
});
console.log(`${email} is now a platform admin.`);
