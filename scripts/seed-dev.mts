// Creates throwaway test accounts and agencies for development and the RLS checks.
//
//   ALLOW_DEV_SEED=1 npm run seed:dev            create or refresh the fixtures
//   ALLOW_DEV_SEED=1 npm run seed:dev -- --clean delete them again
//
// Every account uses an @leta.test address (a reserved, undeliverable domain) and a random
// password. Passwords are written to .dev-credentials.json (git-ignored), never printed.
// Do not run this against a production project.

import { randomBytes } from "node:crypto";
import { writeFileSync, rmSync } from "node:fs";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";

if (process.env.ALLOW_DEV_SEED !== "1") {
  console.error("Refusing to run: set ALLOW_DEV_SEED=1 to confirm this is a development project.");
  process.exit(1);
}
const { values } = parseArgs({ options: { clean: { type: "boolean", default: false } } });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !secret) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local first.");
  process.exit(1);
}
const admin = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } });

type Role = "admin" | "fto" | "trainee";
const AGENCIES = [
  { key: "alpha", name: "Alpha Police Department (test)", slug: "alpha-pd-test", state: "UT", is_demo: false },
  { key: "bravo", name: "Bravo County Sheriff (test)", slug: "bravo-so-test", state: "UT", is_demo: false },
] as const;
const PEOPLE: { key: string; agency: "alpha" | "bravo"; role: Role; name: string }[] = [
  { key: "alpha_admin", agency: "alpha", role: "admin", name: "Alex Admin" },
  { key: "alpha_fto", agency: "alpha", role: "fto", name: "Frankie FTO" },
  { key: "alpha_trainee1", agency: "alpha", role: "trainee", name: "Taylor Trainee" },
  { key: "alpha_trainee2", agency: "alpha", role: "trainee", name: "Jordan Trainee" },
  { key: "bravo_admin", agency: "bravo", role: "admin", name: "Blair Admin" },
  { key: "bravo_fto", agency: "bravo", role: "fto", name: "Bailey FTO" },
  { key: "bravo_trainee1", agency: "bravo", role: "trainee", name: "Casey Trainee" },
];
const PLATFORM = { key: "platform_admin", name: "Pat Platform" };
const emailFor = (key: string) => `${key.replace(/_/g, ".")}@leta.test`;

async function findUserId(email: string): Promise<string | undefined> {
  const { data } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
  return data?.id;
}

async function clean() {
  await admin.from("agencies").delete().in("slug", AGENCIES.map((a) => a.slug));
  for (const key of [PLATFORM.key, ...PEOPLE.map((p) => p.key)]) {
    const id = await findUserId(emailFor(key));
    if (id) await admin.auth.admin.deleteUser(id);
  }
  rmSync(".dev-credentials.json", { force: true });
  console.log("Removed the test agencies and accounts.");
}

async function upsertUser(key: string, name: string) {
  const email = emailFor(key);
  const password = `Leta-${randomBytes(9).toString("base64url")}1`;
  let id = await findUserId(email);
  if (id) {
    const { error } = await admin.auth.admin.updateUserById(id, { password, email_confirm: true });
    if (error) throw new Error(`update ${email}: ${error.message}`);
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name },
    });
    if (error || !data.user) throw new Error(`create ${email}: ${error?.message}`);
    id = data.user.id;
  }
  await admin.from("profiles").update({ full_name: name }).eq("id", id);
  return { id: id!, email, password };
}

async function seed() {
  const credentials: Record<string, { email: string; password: string; id: string }> = {};

  const platform = await upsertUser(PLATFORM.key, PLATFORM.name);
  credentials[PLATFORM.key] = platform;
  await admin.from("platform_admins").upsert({ user_id: platform.id });

  const agencyIds: Record<string, string> = {};
  for (const a of AGENCIES) {
    const { data, error } = await admin
      .from("agencies")
      .upsert(
        { name: a.name, slug: a.slug, state: a.state, is_demo: a.is_demo, created_by: platform.id },
        { onConflict: "slug" },
      )
      .select("id")
      .single();
    if (error || !data) throw new Error(`agency ${a.slug}: ${error?.message}`);
    agencyIds[a.key] = data.id;
  }

  const cohortIds: Record<string, string> = {};
  for (const a of AGENCIES) {
    const { data, error } = await admin
      .from("cohorts")
      .upsert({ agency_id: agencyIds[a.key], name: "Test Academy Class" }, { onConflict: "agency_id,name" })
      .select("id")
      .single();
    if (error || !data) throw new Error(`cohort ${a.key}: ${error?.message}`);
    cohortIds[a.key] = data.id;
  }

  for (const p of PEOPLE) {
    const user = await upsertUser(p.key, p.name);
    credentials[p.key] = user;
    const { error } = await admin.from("memberships").upsert(
      {
        agency_id: agencyIds[p.agency],
        user_id: user.id,
        role: p.role,
        status: "active",
        cohort_id: p.role === "trainee" ? cohortIds[p.agency] : null,
        invited_by: platform.id,
      },
      { onConflict: "agency_id,user_id" },
    );
    if (error) throw new Error(`membership ${p.key}: ${error.message}`);
  }

  // Alpha's FTO supervises trainee 1 only; trainee 2 stays unpaired.
  await admin.from("fto_trainees").upsert(
    {
      agency_id: agencyIds.alpha,
      fto_user_id: credentials.alpha_fto.id,
      trainee_user_id: credentials.alpha_trainee1.id,
    },
    { onConflict: "agency_id,fto_user_id,trainee_user_id" },
  );

  writeFileSync(
    ".dev-credentials.json",
    JSON.stringify({ agencies: AGENCIES.map((a) => ({ ...a, id: agencyIds[a.key] })), users: credentials }, null, 2),
  );
  console.log(
    `Seeded ${AGENCIES.length} agencies and ${PEOPLE.length + 1} accounts. Sign-in details are in .dev-credentials.json.`,
  );
}

if (values.clean) await clean();
else await seed();
