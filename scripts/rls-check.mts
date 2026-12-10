// Signs in as each seeded test account and checks that row-level security keeps agencies apart
// and roles in their lane. Run after `npm run seed:dev`:
//
//   npm run test:rls
//
// Exits non-zero if any check fails.

import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type Creds = {
  agencies: { key: string; slug: string; id: string }[];
  users: Record<string, { email: string; password: string; id: string }>;
};
const creds: Creds = JSON.parse(readFileSync(".dev-credentials.json", "utf8"));
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!;
const agency = (k: string) => creds.agencies.find((a) => a.key === k)!.id;
const ALPHA = agency("alpha");
const BRAVO = agency("bravo");

// Each account signs in once per run: Supabase limits how many sign-ins it takes in five minutes.
const signedIn = new Map<string, SupabaseClient>();

async function as(userKey: string): Promise<SupabaseClient> {
  const existing = signedIn.get(userKey);
  if (existing) return existing;
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const u = creds.users[userKey];
  const { error } = await client.auth.signInWithPassword({ email: u.email, password: u.password });
  if (error) throw new Error(`sign-in ${userKey}: ${error.message}`);
  signedIn.set(userKey, client);
  return client;
}

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`  pass  ${name}`);
  else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? ` (${detail})` : ""}`);
  }
}
const count = async (q: PromiseLike<{ data: unknown[] | null }>) => ((await q).data ?? []).length;

// Trying pages by hand can leave the platform admin in a test agency, which would rightly give it
// access the checks below expect it not to have. Each agency's admin takes it out again.
for (const [admin, agencyId] of [["alpha_admin", ALPHA], ["bravo_admin", BRAVO]]) {
  const client = await as(admin);
  await client.from("memberships").delete().eq("agency_id", agencyId).eq("user_id", creds.users.platform_admin.id);
}

// The checks below expect the seed's pairings: Alpha's FTO has trainee 1, and trainee 2 has no FTO. Pairing trainee 2
// while trying pages by hand would fail three of them, so Alpha's admin puts the seed's pairings back.
{
  const a = await as("alpha_admin");
  const { alpha_fto: fto, alpha_trainee1: trainee1, alpha_trainee2: trainee2 } = creds.users;
  const unpaired = await a.from("fto_trainees").delete().eq("agency_id", ALPHA).eq("trainee_user_id", trainee2.id);
  const paired = await a
    .from("fto_trainees")
    .upsert({ agency_id: ALPHA, fto_user_id: fto.id, trainee_user_id: trainee1.id }, { onConflict: "agency_id,fto_user_id,trainee_user_id", ignoreDuplicates: true });
  const failed = unpaired.error ?? paired.error;
  if (failed) throw new Error(`putting back the seed's pairings: ${failed.message}`);
}

console.log("Tenant isolation");
{
  const t = await as("alpha_trainee1");
  check("trainee sees own agency", (await count(t.from("agencies").select("id").eq("id", ALPHA))) === 1);
  check("trainee can't see another agency", (await count(t.from("agencies").select("id").eq("id", BRAVO))) === 0);
  check(
    "trainee can't see another agency's members",
    (await count(t.from("memberships").select("id").eq("agency_id", BRAVO))) === 0,
  );
  check(
    "trainee can't see another agency's people",
    (await count(t.from("profiles").select("id").eq("id", creds.users.bravo_trainee1.id))) === 0,
  );
  check(
    "trainee can't see another agency's cohorts",
    (await count(t.from("cohorts").select("id").eq("agency_id", BRAVO))) === 0,
  );

  const a = await as("alpha_admin");
  const ins = await a.from("memberships").insert({
    agency_id: BRAVO,
    user_id: creds.users.alpha_trainee2.id,
    role: "admin",
  });
  check("admin can't add members to another agency", Boolean(ins.error));
  const upd = await a.from("agencies").update({ name: "pwned" }).eq("id", BRAVO).select("id");
  check("admin can't edit another agency", (upd.data ?? []).length === 0);
}

console.log("Roles inside an agency");
{
  const t = await as("alpha_trainee1");
  const roster = (await t.from("memberships").select("user_id, role").eq("agency_id", ALPHA)).data ?? [];
  check(
    "trainee sees self and staff, not other trainees",
    !roster.some((r) => r.user_id === creds.users.alpha_trainee2.id) &&
      roster.some((r) => r.user_id === creds.users.alpha_trainee1.id),
  );
  check(
    "trainee can't create cohorts",
    Boolean((await t.from("cohorts").insert({ agency_id: ALPHA, name: "nope" })).error),
  );
  check("trainee can't read audit events", (await count(t.from("audit_events").select("id"))) === 0);
  check("trainee can't read AI usage", (await count(t.from("ai_usage").select("id"))) === 0);
  const promote = await t
    .from("memberships")
    .update({ role: "admin" })
    .eq("user_id", creds.users.alpha_trainee1.id)
    .select("id");
  check("trainee can't promote themselves", (promote.data ?? []).length === 0);

  const t2 = await as("alpha_trainee2");
  check(
    "unpaired trainee can't see someone else's pairing",
    (await count(t2.from("fto_trainees").select("trainee_user_id").eq("agency_id", ALPHA))) === 0,
  );

  const f = await as("alpha_fto");
  check(
    "FTO sees the whole agency roster",
    (await count(f.from("memberships").select("id").eq("agency_id", ALPHA))) >= 4,
  );
  check(
    "FTO can't change roles",
    ((await f.from("memberships").update({ role: "admin" }).eq("user_id", creds.users.alpha_fto.id).select("id"))
      .data ?? []).length === 0,
  );

  const a = await as("alpha_admin");
  const guard = await a.from("agencies").update({ status: "suspended" }).eq("id", ALPHA);
  check("agency admin can't suspend their own agency", Boolean(guard.error));
  const budget = await a.from("agencies").update({ ai_monthly_budget_usd: 99999 }).eq("id", ALPHA);
  check("agency admin can't raise their AI budget", Boolean(budget.error));
  const lastAdmin = await a
    .from("memberships")
    .update({ role: "trainee" })
    .eq("agency_id", ALPHA)
    .eq("user_id", creds.users.alpha_admin.id);
  check("the last admin can't be demoted", Boolean(lastAdmin.error));
}

console.log("Platform admin");
{
  const p = await as("platform_admin");
  check("platform admin sees all agencies", (await count(p.from("agencies").select("id").in("id", [ALPHA, BRAVO]))) === 2);
  const members = (await p.from("memberships").select("role").eq("agency_id", ALPHA)).data ?? [];
  check(
    "platform admin sees agency admins only, not trainees",
    members.length > 0 && members.every((m) => m.role === "admin"),
  );
  check(
    "platform admin can't read an agency's cohorts without a support grant",
    (await count(p.from("cohorts").select("id").eq("agency_id", ALPHA))) === 0,
  );
  check("platform overview works for platform admins", !(await p.rpc("platform_agency_overview")).error);

  const t = await as("alpha_trainee1");
  check("platform overview is refused for everyone else", Boolean((await t.rpc("platform_agency_overview")).error));
}

console.log("Library (phase 2)");
{
  const a = await as("alpha_admin");
  const tag = `rls-${Date.now()}`;
  const cat = await a.from("categories").insert({ agency_id: ALPHA, name: `Category ${tag}` }).select("id").single();
  check("admin can add a category", !cat.error, cat.error?.message);
  const form = await a.from("department_forms").insert({ agency_id: ALPHA, name: `Form ${tag}` }).select("id").single();
  check("admin can add a form", !form.error, form.error?.message);
  const page = `${ALPHA}/forms/${form.data?.id}/${tag}/page-1.png`;
  const version = await a
    .from("form_versions")
    .insert({
      agency_id: ALPHA,
      form_id: form.data?.id,
      version_no: 1,
      source_path: page,
      source_kind: "image",
      source_file_name: "blank.png",
      pages: [{ path: page, width: 100, height: 100 }],
    })
    .select("id")
    .single();
  check("admin can add a draft form version", !version.error, version.error?.message);

  const b = await as("bravo_admin");
  check(
    "another agency's admin can't see the category",
    (await count(b.from("categories").select("id").eq("id", cat.data?.id ?? ""))) === 0,
  );
  check(
    "another agency's admin can't see the form",
    (await count(b.from("department_forms").select("id").eq("id", form.data?.id ?? ""))) === 0,
  );
  check(
    "another agency's admin can't add to this agency's library",
    Boolean((await b.from("categories").insert({ agency_id: ALPHA, name: `Intruder ${tag}` })).error),
  );

  const t = await as("alpha_trainee1");
  check("trainee can read the agency's categories", (await count(t.from("categories").select("id").eq("id", cat.data?.id ?? ""))) === 1);
  check(
    "trainee can't add categories",
    Boolean((await t.from("categories").insert({ agency_id: ALPHA, name: `Trainee ${tag}` })).error),
  );
  check(
    "trainee can't see draft form versions",
    (await count(t.from("form_versions").select("id").eq("id", version.data?.id ?? ""))) === 0,
  );
  const f = await as("alpha_fto");
  check("FTO can see draft form versions", (await count(f.from("form_versions").select("id").eq("id", version.data?.id ?? ""))) === 1);
  check(
    "FTO can't change the library",
    ((await f.from("categories").update({ name: "changed" }).eq("id", cat.data?.id ?? "").select("id")).data ?? []).length === 0,
  );

  // Storage: files live under <agency id>/...
  const docPath = `${ALPHA}/standards/${tag}/check.txt`;
  const up = await a.storage.from("library").upload(docPath, new Blob(["rls check"], { type: "text/plain" }), { contentType: "text/plain" });
  check("admin can upload to the agency's folder", !up.error, up.error?.message);
  check("trainee can read the agency's files", !(await t.storage.from("library").download(docPath)).error);
  check("another agency can't read the file", Boolean((await b.storage.from("library").download(docPath)).error));
  check(
    "another agency can't upload into this agency's folder",
    Boolean((await b.storage.from("library").upload(`${ALPHA}/standards/${tag}/x.txt`, new Blob(["x"]), { contentType: "text/plain" })).error),
  );
  check(
    "trainee can't upload",
    Boolean((await t.storage.from("library").upload(`${ALPHA}/standards/${tag}/t.txt`, new Blob(["x"]), { contentType: "text/plain" })).error),
  );
  check(
    "files outside an agency folder are refused",
    Boolean((await a.storage.from("library").upload(`not-an-agency/${tag}.txt`, new Blob(["x"]), { contentType: "text/plain" })).error),
  );

  // Clean up.
  await a.storage.from("library").remove([docPath]);
  if (form.data) await a.from("department_forms").delete().eq("id", form.data.id);
  if (cat.data) await a.from("categories").delete().eq("id", cat.data.id);
}

console.log("AI library (phase 2b)");
{
  const a = await as("alpha_admin");
  const b = await as("bravo_admin");
  const f = await as("alpha_fto");
  const t = await as("alpha_trainee1");
  const tag = `rls-ai-${Date.now()}`;
  const docId = crypto.randomUUID();
  const doc = await a
    .from("standards_documents")
    .insert({
      id: docId,
      agency_id: ALPHA,
      title: `Doc ${tag}`,
      doc_type: "policy",
      storage_path: `${ALPHA}/standards/${docId}/check.txt`,
      file_name: "check.txt",
      mime_type: "text/plain",
      size_bytes: 10,
    })
    .select("id")
    .single();
  check("admin can add a document", !doc.error, doc.error?.message);

  const embedding = JSON.stringify(Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0)));
  const section = { agency_id: ALPHA, document_id: docId, heading: "Check", content: `Impound inventory ${tag}`, embedding };
  const chunk = await a.from("standards_chunks").insert({ ...section, ordinal: 0 }).select("id").single();
  check("admin can add document sections", !chunk.error, chunk.error?.message);
  const chunkId = chunk.data?.id ?? "";
  check("trainee can read the agency's sections", (await count(t.from("standards_chunks").select("id").eq("id", chunkId))) === 1);
  check("another agency can't read the sections", (await count(b.from("standards_chunks").select("id").eq("id", chunkId))) === 0);
  check("trainee can't add sections", Boolean((await t.from("standards_chunks").insert({ ...section, ordinal: 1 })).error));
  check("another agency can't add sections here", Boolean((await b.from("standards_chunks").insert({ ...section, ordinal: 2 })).error));

  const search = { p_agency_id: ALPHA, p_query: "impound inventory", p_query_embedding: embedding, p_match_count: 50 };
  const mine = await t.rpc("match_standards_chunks", search);
  check(
    "search finds the agency's sections by meaning and keywords",
    !mine.error && (mine.data as { id: string }[]).some((r) => r.id === chunkId),
    mine.error?.message,
  );
  const theirs = await b.rpc("match_standards_chunks", search);
  check("search returns nothing from another agency", !theirs.error && (theirs.data ?? []).length === 0, theirs.error?.message);

  const job = await a
    .from("generation_jobs")
    .insert({ agency_id: ALPHA, kind: "library_proposals", created_by: creds.users.alpha_admin.id })
    .select("id")
    .single();
  check("admin can record an AI run", !job.error, job.error?.message);
  const proposal = await a
    .from("ai_proposals")
    .insert({ agency_id: ALPHA, job_id: job.data?.id, kind: "category", title: `Proposal ${tag}`, payload: { name: tag, description: "" } })
    .select("id")
    .single();
  check("admin can store a proposal", !proposal.error, proposal.error?.message);
  const proposalId = proposal.data?.id ?? "";
  check("FTO can't see AI proposals", (await count(f.from("ai_proposals").select("id").eq("id", proposalId))) === 0);
  check("trainee can't see AI runs", (await count(t.from("generation_jobs").select("id").eq("id", job.data?.id ?? ""))) === 0);
  check("another agency can't see the proposal", (await count(b.from("ai_proposals").select("id").eq("id", proposalId))) === 0);
  check(
    "FTO can't add proposals",
    Boolean((await f.from("ai_proposals").insert({ agency_id: ALPHA, job_id: job.data?.id, kind: "category", title: "x", payload: {} })).error),
  );
  check(
    "signed-in users can't write AI usage",
    Boolean((await a.from("ai_usage").insert({ agency_id: ALPHA, feature: "rls", model: "rls" })).error),
  );
  check("signed-in users can't call the spend function", Boolean((await a.rpc("agency_ai_month_spend", { p_agency_id: ALPHA })).error));

  if (job.data) await a.from("generation_jobs").delete().eq("id", job.data.id);
  if (doc.data) await a.from("standards_documents").delete().eq("id", docId);
}

console.log("Legal library and tutor (phase 3)");
{
  const p = await as("platform_admin");
  const a = await as("alpha_admin");
  const b = await as("bravo_admin");
  const f = await as("alpha_fto");
  const t = await as("alpha_trainee1");
  const tag = `rls-law-${Date.now()}`;
  const embedding = JSON.stringify(Array.from({ length: 1536 }, (_, i) => (i === 1 ? 1 : 0)));
  const newSource = (agencyId: string | null) => {
    const id = crypto.randomUUID();
    return {
      id,
      agency_id: agencyId,
      title: `${agencyId ? "Own" : "Shared"} ${tag} ${id.slice(0, 4)}`,
      level: "state",
      jurisdiction: "UT",
      storage_path: `${agencyId ?? "shared"}/law/${id}/check.txt`,
      file_name: "check.txt",
      mime_type: "text/plain",
      size_bytes: 10,
    };
  };
  const newSection = (sourceId: string, number: string) => ({
    source_id: sourceId,
    ordinal: 0,
    number,
    number_key: number,
    citation: `Check § ${number}`,
    heading: "Check",
    body: `Assault check ${tag}`,
    embedding,
  });

  const shared = await p.from("law_sources").insert(newSource(null)).select("id").single();
  check("platform admin can add shared law", !shared.error, shared.error?.message);
  check("agency admin can't add shared law", Boolean((await a.from("law_sources").insert(newSource(null))).error));
  check("platform admin can't add to an agency's own law", Boolean((await p.from("law_sources").insert(newSource(ALPHA))).error));
  const own = await a.from("law_sources").insert(newSource(ALPHA)).select("id").single();
  check("agency admin can add private law", !own.error, own.error?.message);
  const sharedId = shared.data?.id ?? "";
  const ownId = own.data?.id ?? "";

  const s = await p.from("law_sections").insert(newSection(sharedId, "90-9-901")).select("id, agency_id").single();
  const o = await a.from("law_sections").insert(newSection(ownId, "90-9-902")).select("id, agency_id").single();
  check("sections belong to their source's library", s.data?.agency_id === null && o.data?.agency_id === ALPHA, s.error?.message ?? o.error?.message);
  const sharedSection = s.data?.id ?? "";
  const ownSection = o.data?.id ?? "";
  check(
    "another agency can't add sections to private law",
    Boolean((await b.from("law_sections").insert({ ...newSection(ownId, "90-9-903"), agency_id: BRAVO })).error),
  );
  check("every agency reads shared sections", (await count(b.from("law_sections").select("id").eq("id", sharedSection))) === 1);
  check("another agency can't read private sections", (await count(b.from("law_sections").select("id").eq("id", ownSection))) === 0);
  check("platform admin can't read private sections", (await count(p.from("law_sections").select("id").eq("id", ownSection))) === 0);

  const train = (who: SupabaseClient, agencyId: string, sectionId: string) =>
    who.from("agency_training_statutes").insert({ agency_id: agencyId, law_section_id: sectionId }).select("id").single();
  check("agency admin can train on shared law", !(await train(a, ALPHA, sharedSection)).error);
  check("FTO can't change the training set", Boolean((await train(f, ALPHA, ownSection)).error));
  check("an agency can't train on another's private law", Boolean((await train(b, BRAVO, ownSection)).error));
  check("another agency can't see the training set", (await count(b.from("agency_training_statutes").select("id").eq("agency_id", ALPHA))) === 0);
  check("shared law in use can't be deleted", (await p.from("law_sources").delete().eq("id", sharedId)).error?.code === "23503");

  const search = { p_agency_id: ALPHA, p_query: "assault check", p_query_embedding: embedding, p_match_count: 60 };
  const mine = await t.rpc("match_law_sections", search);
  const ids = ((mine.data ?? []) as { id: string }[]).map((r) => r.id);
  check("training search finds trained sections only", !mine.error && ids.includes(sharedSection) && !ids.includes(ownSection), mine.error?.message);
  const theirs = await b.rpc("match_law_sections", { ...search, p_training_only: false });
  check("search returns nothing for another agency", !theirs.error && (theirs.data ?? []).length === 0, theirs.error?.message);

  const note = `secret ${tag}`;
  const { data: bodyRow } = await a.from("law_sections").select("body_hash").eq("id", sharedSection).single();
  await a
    .from("agency_training_statutes")
    .update({
      elements: [{ id: "1", text: "Check", quote: "Assault", quote_verified: true }],
      note,
      elements_status: "verified",
      elements_origin: "manual",
      elements_body_hash: bodyRow?.body_hash,
      elements_verified_at: new Date().toISOString(),
    })
    .eq("agency_id", ALPHA)
    .eq("law_section_id", sharedSection);
  const offered = await b.rpc("verified_elements_elsewhere", { p_agency_id: BRAVO, p_law_section_id: sharedSection });
  const offeredText = JSON.stringify(offered.data ?? null);
  check(
    "verified elements are offered to other agencies without saying whose they are",
    !offered.error && offered.data?.length === 1 && !offeredText.includes(note) && !offeredText.includes(ALPHA),
    offered.error?.message,
  );
  check(
    "trainees can't ask for them",
    Boolean((await t.rpc("verified_elements_elsewhere", { p_agency_id: ALPHA, p_law_section_id: sharedSection })).error),
  );

  const courtCase = await p.from("case_law").insert({ name: `Case ${tag}`, citation: tag, citation_key: tag, jurisdiction: "US" }).select("id").single();
  check("platform admin can add a shared case", !courtCase.error, courtCase.error?.message);
  check(
    "agency admin can't change a shared case",
    ((await a.from("case_law").update({ treatment: "good_law" }).eq("id", courtCase.data?.id ?? "").select("id")).data ?? []).length === 0,
  );

  const threadId = crypto.randomUUID();
  const trainee = creds.users.alpha_trainee1.id;
  const thread = await t.from("tutor_threads").insert({ id: threadId, agency_id: ALPHA, user_id: trainee, title: tag });
  const message = { thread_id: threadId, agency_id: ALPHA, user_id: trainee, role: "user", parts: [{ type: "text", text: tag }] };
  check("trainee can start a tutor conversation", !thread.error && !(await t.from("tutor_messages").insert(message)).error, thread.error?.message);
  const others: [string, SupabaseClient][] = [["agency admin", a], ["FTO", f], ["platform admin", p]];
  for (const [who, client] of others) {
    check(`${who} can't read a trainee's tutor conversation`, (await count(client.from("tutor_messages").select("id").eq("thread_id", threadId))) === 0);
  }
  check("nobody else can write into it", Boolean((await a.from("tutor_messages").insert(message)).error));

  const sharedPath = `shared/law/${tag}/check.txt`;
  const file = () => new Blob(["rls check"], { type: "text/plain" });
  const upload = await p.storage.from("library").upload(sharedPath, file(), { contentType: "text/plain" });
  check("platform admin can upload to the shared folder", !upload.error, upload.error?.message);
  check(
    "agency admin can't upload there",
    Boolean((await a.storage.from("library").upload(`shared/law/${tag}/a.txt`, file(), { contentType: "text/plain" })).error),
  );
  check(
    "platform admin can't upload to an agency's folder",
    Boolean((await p.storage.from("library").upload(`${ALPHA}/law/${tag}/p.txt`, file(), { contentType: "text/plain" })).error),
  );

  // Clean up.
  await p.storage.from("library").remove([sharedPath]);
  await t.from("tutor_threads").delete().eq("id", threadId);
  await a.from("agency_training_statutes").delete().eq("agency_id", ALPHA).in("law_section_id", [sharedSection, ownSection].filter(Boolean));
  if (courtCase.data) await p.from("case_law").delete().eq("id", courtCase.data.id);
  if (shared.data) await p.from("law_sources").delete().eq("id", sharedId);
  if (own.data) await a.from("law_sources").delete().eq("id", ownId);
}

console.log("Learn (phase 4)");
{
  const tag = `rls-${Date.now()}`;
  const [a, f, t, t2, b, p] = [await as("alpha_admin"), await as("alpha_fto"), await as("alpha_trainee1"), await as("alpha_trainee2"), await as("bravo_admin"), await as("platform_admin")];
  const sees = (who: SupabaseClient, table: string, column: string, id: string) => count(who.from(table).select(column).eq(column, id));

  const mod = await f.from("modules").insert({ agency_id: ALPHA, title: `Module ${tag}` }).select("id").single();
  const moduleId = mod.data?.id ?? "";
  check("FTO can draft a module", !mod.error, mod.error?.message);
  const les = await f.from("lessons").insert({ agency_id: ALPHA, module_id: moduleId, title: `Lesson ${tag}` }).select("id").single();
  const lessonId = les.data?.id ?? "";
  const draft = await f.rpc("create_lesson_draft", { p_lesson_id: lessonId });
  const versionId = (draft.data as string | null) ?? "";
  const saved = await f.rpc("save_lesson_draft", {
    p_version_id: versionId,
    p_blocks: [{ id: "t001", type: "text", title: "", body: tag }],
    p_keys: { t001: { secret: tag } },
    p_sources: [{ kind: "policy", ref: "policy:00000000", label: tag }],
    p_review_notes: [tag],
  });
  check("FTO can write a lesson", !les.error && !draft.error && !saved.error, (les.error ?? draft.error ?? saved.error)?.message);
  check("trainee can't see drafts", (await sees(t, "modules", "id", moduleId)) + (await sees(t, "lessons", "id", lessonId)) + (await sees(t, "lesson_versions", "id", versionId)) === 0);
  check("another agency can't see them", (await sees(b, "modules", "id", moduleId)) + (await sees(b, "lesson_keys", "version_id", versionId)) === 0);
  check("platform admin can't see them", (await sees(p, "modules", "id", moduleId)) + (await sees(p, "lesson_versions", "id", versionId)) === 0);
  check("trainee can't draft a module", Boolean((await t.from("modules").insert({ agency_id: ALPHA, title: `No ${tag}` })).error));
  check("another agency can't add lessons here", Boolean((await b.from("lessons").insert({ agency_id: ALPHA, module_id: moduleId, title: "No" })).error));

  // The seed leaves fto_can_publish off.
  check("FTO can't publish a lesson", Boolean((await f.rpc("publish_lesson", { p_version_id: versionId })).error));
  check("FTO can't publish a module", Boolean((await f.from("modules").update({ status: "published" }).eq("id", moduleId)).error));
  const live = await a.rpc("publish_lesson", { p_version_id: versionId });
  const liveModule = await a.from("modules").update({ status: "published" }).eq("id", moduleId);
  check("agency admin can publish both", !live.error && !liveModule.error, (live.error ?? liveModule.error)?.message);
  check(
    "trainee sees them once they're published",
    (await sees(t, "modules", "id", moduleId)) === 1 && (await sees(t, "lessons", "id", lessonId)) === 1 && (await sees(t, "lesson_versions", "id", versionId)) === 1 && (await sees(t, "lesson_sources", "version_id", versionId)) === 1,
  );
  check("trainee can't read the answers", (await sees(t, "lesson_keys", "version_id", versionId)) === 0);
  check("another agency still can't see them", (await sees(b, "modules", "id", moduleId)) === 0);
  check("FTO can't change what's published", Boolean((await f.from("lessons").update({ title: "Changed" }).eq("id", lessonId)).error));
  check("nobody can change a published lesson's answers", Boolean((await a.from("lesson_keys").update({ keys: {} }).eq("version_id", versionId)).error));

  const attempt = { agency_id: ALPHA, user_id: creds.users.alpha_trainee1.id, lesson_id: lessonId, version_id: versionId, block_id: "t001", block_type: "text", response: {}, result: {}, passed: true };
  check("trainee can't record their own score", Boolean((await t.from("lesson_attempts").insert(attempt)).error));
  check("trainee can't mark a lesson finished", Boolean((await t.from("lesson_progress").insert({ agency_id: ALPHA, user_id: creds.users.alpha_trainee1.id, lesson_id: lessonId, version_id: versionId })).error));
  check("admins can't either", Boolean((await a.from("lesson_progress").insert({ agency_id: ALPHA, user_id: creds.users.alpha_trainee1.id, lesson_id: lessonId, version_id: versionId })).error));
  check("a trainee can't see another's attempts", (await count(t2.from("lesson_attempts").select("id").eq("user_id", creds.users.alpha_trainee1.id))) === 0);

  const second = await a.from("modules").insert({ agency_id: ALPHA, title: `Second ${tag}` }).select("id").single();
  const secondId = second.data?.id ?? "";
  const needs = await a.from("module_prerequisites").insert({ agency_id: ALPHA, module_id: secondId, requires_module_id: moduleId });
  const circle = await a.from("module_prerequisites").insert({ agency_id: ALPHA, module_id: moduleId, requires_module_id: secondId });
  check("modules can require each other, but not in a circle", !needs.error && Boolean(circle.error), needs.error?.message);

  // Clean up.
  for (const id of [secondId, moduleId].filter(Boolean)) {
    const gone = await a.from("modules").delete().eq("id", id).select("id");
    if (!gone.data?.length) check("test module can be deleted", false, gone.error?.message);
  }
}

console.log("Public links (phase 5)");
{
  const tag = `rls-${Date.now()}`;
  const [a, t, p] = [await as("alpha_admin"), await as("alpha_trainee1"), await as("platform_admin")];
  const anon = createClient(url, key, { auth: { persistSession: false } });
  const mod = await a.from("modules").insert({ agency_id: ALPHA, title: `Share ${tag}` }).select("id").single();
  const link = { agency_id: ALPHA, target: "module", module_id: mod.data?.id };
  check("agency admin can't make a public link", Boolean((await a.from("public_share_links").insert(link)).error));
  const byPlatform = await p.from("public_share_links").insert(link);
  check("platform admin can't make one for a customer agency", Boolean(byPlatform.error?.message.includes("demo agency")), byPlatform.error?.message ?? "it was allowed");
  check("nobody can choose a link's address", Boolean((await p.from("public_share_links").insert({ ...link, token: "x".repeat(43) })).error));
  check("agency admin can't see public links", (await count(a.from("public_share_links").select("id"))) === 0 && (await count(a.rpc("share_links_overview"))) === 0);
  check("trainee can't list or read demo modules", (await count(t.rpc("list_demo_modules"))) === 0 && !(await t.rpc("get_demo_module", { p_module_id: mod.data?.id })).data);
  check("a customer agency's module can't be read as a demo", !(await a.rpc("get_demo_module", { p_module_id: mod.data?.id })).data);
  const nothing = await anon.rpc("get_shared_content", { p_token: "x".repeat(43) });
  check("a made-up link opens nothing", !nothing.error && nothing.data === null, nothing.error?.message);
  check("visitors can't read links or what others did", Boolean((await anon.from("public_share_links").select("id")).error) && Boolean((await anon.from("public_share_events").select("id")).error));
  check("visitors can't read lessons or answers", Boolean((await anon.from("lesson_versions").select("id")).error) && Boolean((await anon.from("lesson_keys").select("version_id")).error));
  const event = { p_token: "x".repeat(43), p_lesson_id: null, p_kind: "view", p_visitor_hash: "x".repeat(32), p_network_hash: "x".repeat(32) };
  check("only the server records visits", Boolean((await anon.rpc("record_share_event", event)).error) && Boolean((await p.rpc("record_share_event", event)).error));
  if (mod.data) await a.from("modules").delete().eq("id", mod.data.id);
}

console.log("Test (phase 6)");
{
  const tag = `rls-${Date.now()}`;
  const [a, f, t, t2, b, p] = [await as("alpha_admin"), await as("alpha_fto"), await as("alpha_trainee1"), await as("alpha_trainee2"), await as("bravo_admin"), await as("platform_admin")];
  const sees = (who: SupabaseClient, table: string, column: string, id: string) => count(who.from(table).select(column).eq(column, id));
  const [trainee1, trainee2] = [creds.users.alpha_trainee1.id, creds.users.alpha_trainee2.id];

  const draft = async (who: SupabaseClient, agencyId: string, title: string) => {
    const s = await who.from("scenarios").insert({ agency_id: agencyId, title }).select("id").single();
    const v = s.data ? await who.rpc("create_scenario_draft", { p_scenario_id: s.data.id }) : null;
    const saved = v?.data ? await who.rpc("save_scenario_draft", { p_version_id: v.data, p_content: { narrative: tag, tasks: [{ id: "t001", type: "report" }] }, p_keys: { secret: tag }, p_sources: [{ kind: "policy", ref: "policy:00000000", label: tag }] }) : null;
    return { scenarioId: (s.data?.id as string) ?? "", versionId: (v?.data as string) ?? "", error: s.error ?? v?.error ?? saved?.error ?? null };
  };
  const one = await draft(f, ALPHA, `Scenario ${tag}`);
  check("FTO can draft a scenario", !one.error, one.error?.message);
  check("trainee and another agency can't", Boolean((await draft(t, ALPHA, "No")).error) && Boolean((await draft(b, ALPHA, "No")).error));
  check("FTO can't publish by default", Boolean((await f.rpc("publish_scenario", { p_version_id: one.versionId })).error));
  const live = await a.rpc("publish_scenario", { p_version_id: one.versionId });
  check("admin can publish", !live.error, live.error?.message);
  check("nobody changes a published scenario's answers", Boolean((await a.from("scenario_keys").update({ keys: {} }).eq("version_id", one.versionId)).error));
  check(
    "trainee sees nothing of a scenario that isn't theirs",
    (await sees(t, "scenarios", "id", one.scenarioId)) + (await sees(t, "scenario_versions", "id", one.versionId)) + (await sees(t, "scenario_keys", "version_id", one.versionId)) + (await sees(t, "scenario_sources", "version_id", one.versionId)) === 0,
  );
  check("another agency and the platform admin see nothing either", (await sees(b, "scenarios", "id", one.scenarioId)) + (await sees(b, "scenario_keys", "version_id", one.versionId)) + (await sees(p, "scenarios", "id", one.scenarioId)) + (await sees(p, "scenario_keys", "version_id", one.versionId)) === 0);

  const save = (who: SupabaseClient, id: string | null, recipients: string[], title = `Assignment ${tag}`) =>
    who.rpc("save_assignment", {
      p_assignment_id: id,
      p_agency_id: ALPHA,
      p_details: { title, instructions: "", forms_mode: "identify", library_open: false, tutor_allowed: false, time_limit_minutes: 30, max_attempts: 1, results: "after_review", lessons_first: false, opens_at: new Date(Date.now() + 86_400_000).toISOString(), due_at: null },
      p_items: [{ scenario_id: one.scenarioId, sort_order: 0 }],
      p_category_ids: [],
      p_recipient_ids: recipients,
    });
  const assigned = await save(f, null, [trainee1]);
  const assignmentId = (assigned.data as string | null) ?? "";
  check("FTO can assign to their own trainee", !assigned.error, assigned.error?.message);
  check("but not to someone else's", Boolean((await save(f, null, [trainee2], `No ${tag}`)).error) && (await count(a.from("assignments").select("id").eq("title", `No ${tag}`))) === 0);
  check("trainee can't assign anything", Boolean((await save(t, null, [trainee1])).error) && Boolean((await t.from("assignment_recipients").insert({ agency_id: ALPHA, assignment_id: assignmentId, user_id: trainee1 })).error));
  check("the trainee sees the assignment and the title, but not the facts or answers", (await sees(t, "assignments", "id", assignmentId)) === 1 && (await sees(t, "scenarios", "id", one.scenarioId)) === 1 && (await sees(t, "scenario_versions", "id", one.versionId)) + (await sees(t, "scenario_keys", "version_id", one.versionId)) === 0);
  check("others don't see it", (await sees(t2, "assignments", "id", assignmentId)) + (await sees(b, "assignments", "id", assignmentId)) === 0);
  // Nothing is really started: work can't be deleted again.
  const early = await t.rpc("start_submission", { p_scenario_id: one.scenarioId, p_assignment_id: assignmentId });
  check("it can't be started before it opens", Boolean(early.error?.message.includes("open yet")), early.error?.message ?? "it started");
  check("or by someone it isn't for", Boolean((await t2.rpc("start_submission", { p_scenario_id: one.scenarioId, p_assignment_id: assignmentId })).error) && Boolean((await t.rpc("start_submission", { p_scenario_id: one.scenarioId, p_assignment_id: null })).error));
  const work = { agency_id: ALPHA, user_id: trainee1, scenario_id: one.scenarioId, version_id: one.versionId, attempt_no: 1, forms_mode: "shown", library_open: true, tutor_allowed: true, results: "immediate" };
  check("trainee can't write work or scores directly", Boolean((await t.from("submissions").insert(work)).error) && Boolean((await t.rpc("save_submission_scores", { p_submission_version_id: one.versionId, p_scores: [] })).error));

  const path = `${ALPHA}/${crypto.randomUUID()}/clip.mp4`;
  const file = () => new Blob([new Uint8Array(32)], { type: "video/mp4" });
  const up = (who: SupabaseClient, to: string) => who.storage.from("footage").upload(to, file(), { contentType: "video/mp4" });
  const sent = await up(a, path);
  check("admin can upload footage", !sent.error, sent.error?.message);
  check("FTO, trainee and another agency can't", Boolean((await up(f, path.replace("clip", "f"))).error) && Boolean((await up(t, path.replace("clip", "t"))).error) && Boolean((await up(b, path.replace("clip", "b"))).error));
  check("only admins can make a link to it", Boolean((await a.storage.from("footage").createSignedUrl(path, 60)).data?.signedUrl) && !(await t.storage.from("footage").createSignedUrl(path, 60)).data && !(await b.storage.from("footage").createSignedUrl(path, 60)).data);
  check("its address doesn't work without a link", !(await fetch(`${url}/storage/v1/object/public/footage/${path}`)).ok);
  check("trainee can't see footage or report types", (await count(t.from("video_assets").select("id"))) + (await count(t.from("report_types").select("id"))) + (await count(t.from("video_access_log").select("id"))) === 0);

  // Clean up.
  await a.storage.from("footage").remove([path]);
  if (assignmentId) await a.from("assignments").delete().eq("id", assignmentId);
  const gone = await a.from("scenarios").delete().eq("id", one.scenarioId).select("id");
  check("test scenario can be deleted", gone.data?.length === 1, gone.error?.message);
}

console.log("Courses");
{
  const tag = `rls-${Date.now()}`;
  const [a, f, t, b, p] = [await as("alpha_admin"), await as("alpha_fto"), await as("alpha_trainee1"), await as("bravo_admin"), await as("platform_admin")];
  const sees = (who: SupabaseClient, table: string, column: string, id: string) => count(who.from(table).select(column).eq(column, id));
  const trainee1 = creds.users.alpha_trainee1.id;
  const mod = await a.from("modules").insert({ agency_id: ALPHA, title: `Course module ${tag}` }).select("id").single();
  const theirs = await b.from("modules").insert({ agency_id: BRAVO, title: `Course module ${tag}` }).select("id").single();
  const moduleId = (mod.data?.id as string | undefined) ?? "";
  const course = (who: SupabaseClient, items: object[], title = `Course ${tag}`, agencyId = ALPHA) =>
    who.rpc("save_course", { p_course_id: null, p_agency_id: agencyId, p_title: title, p_description: "", p_items: items });

  const made = await course(a, [{ module_id: moduleId, sort_order: 0 }]);
  const courseId = (made.data as string | null) ?? "";
  check("agency admin can build a course", !made.error && (await sees(a, "course_items", "course_id", courseId)) === 1, made.error?.message);
  // The seed leaves fto_can_publish off.
  check("FTO can't, while FTOs can't publish", Boolean((await course(f, [], `FTO ${tag}`)).error) && Boolean((await f.from("course_items").insert({ agency_id: ALPHA, course_id: courseId, module_id: moduleId })).error));
  check("trainee and another agency can't", Boolean((await course(t, [], `No ${tag}`)).error) && Boolean((await course(b, [], `No ${tag}`)).error));
  check("a course can't hold another agency's module", Boolean((await course(a, [{ module_id: theirs.data?.id, sort_order: 0 }], `Theirs ${tag}`)).error));
  check("trainee can read it", (await sees(t, "courses", "id", courseId)) === 1 && (await sees(t, "course_items", "course_id", courseId)) === 1);
  check("another agency and the platform admin can't", (await sees(b, "courses", "id", courseId)) + (await sees(b, "course_items", "course_id", courseId)) + (await sees(p, "courses", "id", courseId)) === 0);
  check("nobody can move it to another agency", Boolean((await a.from("courses").update({ agency_id: BRAVO }).eq("id", courseId)).error));
  check("trainee can't change or delete it", (await t.from("courses").update({ title: "No" }).eq("id", courseId).select("id")).data?.length !== 1 && (await t.from("courses").delete().eq("id", courseId).select("id")).data?.length !== 1);

  const assign = (items: object[]) =>
    f.rpc("save_assignment", {
      p_assignment_id: null,
      p_agency_id: ALPHA,
      p_details: { title: `Course assignment ${tag}`, instructions: "", forms_mode: "identify", library_open: false, tutor_allowed: false, time_limit_minutes: null, max_attempts: null, results: "after_review", lessons_first: false, opens_at: null, due_at: null },
      p_items: items,
      p_category_ids: [],
      p_recipient_ids: [trainee1],
    });
  const given = await assign([{ course_id: courseId, sort_order: 0 }]);
  const assignmentId = (given.data as string | null) ?? "";
  check("FTO can assign a course to their trainee", !given.error && (await sees(t, "assignment_items", "assignment_id", assignmentId)) === 1, given.error?.message);
  check("an assignment item is one thing", Boolean((await assign([{ course_id: courseId, module_id: moduleId, sort_order: 0 }])).error));
  check("an assigned course can't be deleted", Boolean((await a.from("courses").delete().eq("id", courseId)).error));

  // Clean up.
  if (assignmentId) await a.from("assignments").delete().eq("id", assignmentId);
  const gone = await a.from("courses").delete().eq("id", courseId).select("id");
  check("it can be deleted once nothing has it", gone.data?.length === 1, gone.error?.message);
  if (moduleId) await a.from("modules").delete().eq("id", moduleId);
  if (theirs.data) await b.from("modules").delete().eq("id", theirs.data.id);
}

console.log("Review (phase 7)");
{
  const [a, f, t, b, p] = [await as("alpha_admin"), await as("alpha_fto"), await as("alpha_trainee1"), await as("bravo_admin"), await as("platform_admin")];
  // Work can't be deleted again, so this looks at what's been handed in by hand, if anything has. It belongs to
  // the platform admin's account, which was taken out of the agency above.
  const { data: work } = await a.from("submission_versions").select("id, submission_id, user_id").eq("agency_id", ALPHA).eq("user_id", creds.users.platform_admin.id).limit(1).maybeSingle();
  const version = (work?.id as string | undefined) ?? crypto.randomUUID();
  const submission = (work?.submission_id as string | undefined) ?? crypto.randomUUID();
  const others: [string, SupabaseClient][] = [["another FTO", f], ["a trainee", t], ["another agency", b], ["someone who left", p]];
  const refused = async (what: string, run: (who: SupabaseClient) => PromiseLike<{ error: unknown }>) => {
    const got = await Promise.all(others.map(async ([name, who]) => ((await run(who)).error ? null : name)));
    check(what, got.every((x) => x === null), got.filter(Boolean).join(", "));
  };
  await refused("others can't score work", (who) => who.rpc("score_submission_item", { p_submission_version_id: version, p_task_id: "t001", p_item: "x", p_score: 1 }));
  await refused("or take AI's scores", (who) => who.rpc("accept_suggested_scores", { p_submission_version_id: version, p_task_id: "t001" }));
  await refused("or write its summary", (who) => who.rpc("save_review_summary", { p_submission_version_id: version, p_summary: "x" }));
  await refused("or approve it", (who) => who.rpc("decide_review", { p_submission_version_id: version, p_decision: "approved", p_summary: "" }));
  await refused("or take an approval back", (who) => who.rpc("reopen_review", { p_submission_version_id: version }));
  const says = (by: string, over = {}) => ({ agency_id: ALPHA, submission_id: submission, submission_version_id: version, task_id: "t001", body: "rls", created_by: by, ...over });
  await refused("or comment on it", async (who) => who.from("submission_comments").insert(says((await who.auth.getUser()).data.user!.id)));
  const direct = await a.from("submission_scores").update({ note: "rls" }).eq("submission_version_id", version).select("id");
  check("nobody changes scores directly", !direct.data?.length, `${direct.data?.length} rows`);
  check("or writes a decision", Boolean((await a.from("submission_reviews").insert({ agency_id: ALPHA, submission_id: submission, submission_version_id: version })).error));
  check("only the server stores what AI says", Boolean((await a.rpc("save_submission_scores", { p_submission_version_id: version, p_scores: [], p_feedback: {}, p_comments: [] })).error) && Boolean((await a.from("submission_comments").insert(says(creds.users.alpha_admin.id, { suggested: true }))).error));
  if (work) {
    check("an admin doesn't comment in someone else's name", Boolean((await a.from("submission_comments").insert(says(creds.users.alpha_fto.id))).error));
    const said = await a.from("submission_comments").insert(says(creds.users.alpha_admin.id)).select("id").single();
    check("an admin can comment", !said.error, said.error?.message);
    if (said.data) {
      const moved = await a.from("submission_comments").update({ quote: "made up", start_at: 0, end_at: 7 }).eq("id", said.data.id).select("id");
      check("what a comment points at can't be changed", !moved.data?.length, "it was changed");
      const seen = await Promise.all(others.map(([, who]) => count(who.from("submission_comments").select("id").eq("id", said.data.id))));
      check("nobody else sees it", seen.every((n) => n === 0));
      const gone = await a.from("submission_comments").delete().eq("id", said.data.id).select("id");
      check("and the admin can delete it", gone.data?.length === 1, gone.error?.message);
    }
  }
}

console.log("Compliance (phase 8)");
{
  const tag = `rls-${Date.now()}`;
  const [a, f, t, b, p] = [await as("alpha_admin"), await as("alpha_fto"), await as("alpha_trainee1"), await as("bravo_admin"), await as("platform_admin")];
  const anon = createClient(url, key, { auth: { persistSession: false } });
  const others = [t, b, p, anon];
  const refused = async (run: (who: SupabaseClient) => PromiseLike<{ error: unknown }>, who = others) => (await Promise.all(who.map(async (w) => Boolean((await run(w)).error)))).every(Boolean);

  const made = await f.from("scenarios").insert({ agency_id: ALPHA, title: `Checked ${tag}` }).select("id").single();
  const scenarioId = (made.data?.id as string | undefined) ?? "";
  const draft = await f.rpc("create_scenario_draft", { p_scenario_id: scenarioId });
  const versionId = (draft.data as string | null) ?? "";
  await f.rpc("save_scenario_draft", { p_version_id: versionId, p_content: { narrative: tag, tasks: [{ id: "t001", type: "report" }] }, p_keys: {}, p_sources: [] });

  const target = { p_lesson_version_id: null, p_scenario_version_id: versionId, p_reason: "asked" };
  check("a trainee, another agency and the platform admin can't start a check", await refused((who) => who.rpc("start_content_check", target)));
  const started = await f.rpc("start_content_check", target);
  const checkId = (started.data as string | null) ?? "";
  check("FTO can start a check", !started.error, started.error?.message);
  check("only one runs at a time", Boolean((await a.rpc("start_content_check", target)).error));
  check("staff see it, nobody else does", (await count(a.from("content_checks").select("id").eq("id", checkId))) === 1 && (await Promise.all(others.map((who) => count(who.from("content_checks").select("id").eq("id", checkId))))).every((n) => n === 0));
  const overview = async (who: SupabaseClient) => ((await who.rpc("content_check_overview", { p_agency_id: ALPHA })).data ?? []) as { content_id: string; running: boolean }[];
  check("the overview shows it to staff", (await overview(a)).some((r) => r.content_id === scenarioId && r.running));
  check("and nothing to another agency", (await overview(b)).length === 0);

  const finding = { agency_id: ALPHA, check_id: checkId, kind: "policy_conflict", severity: "low", part_id: "t001", problem: "rls" };
  check("only the server writes what was found", await refused((who) => who.rpc("finish_content_check", { p_check_id: checkId, p_findings: [], p_sources: 0, p_note: "" }), [a, f, ...others]) && await refused((who) => who.from("content_findings").insert(finding), [a, f, ...others]));
  check("nobody changes a check directly", await refused((who) => who.from("content_checks").update({ status: "done" }).eq("id", checkId), [a, f, ...others]) && await refused((who) => who.from("content_checks").delete().eq("id", checkId), [a, f, ...others]));
  check("only the server asks what every agency has to check again", await refused((who) => who.rpc("outdated_content", { p_limit: 10, p_agency_id: null }), [a, f, ...others]));
  const decide = { p_finding_id: crypto.randomUUID(), p_status: "dismissed", p_note: "rls check" };
  check("a finding that isn't there can't be dismissed", await refused((who) => who.rpc("resolve_finding", decide), [a, f, ...others]));
  check("FTO can't publish with a reason either", Boolean((await f.rpc("publish_scenario", { p_version_id: versionId, p_note: "rls check" })).error));

  const gone = await a.from("scenarios").delete().eq("id", scenarioId).select("id");
  check("test scenario can be deleted, and its checks go with it", gone.data?.length === 1 && (await count(a.from("content_checks").select("id").eq("id", checkId))) === 0, gone.error?.message);
}

console.log("Dashboards and support (phase 9)");
{
  const [a, f, t, t2, b, p] = [await as("alpha_admin"), await as("alpha_fto"), await as("alpha_trainee1"), await as("alpha_trainee2"), await as("bravo_admin"), await as("platform_admin")];
  const anon = createClient(url, key, { auth: { persistSession: false } });
  const [trainee1, trainee2] = [creds.users.alpha_trainee1.id, creds.users.alpha_trainee2.id];
  type Figures = { people: number; each: { userId: string }[] } | null;
  const ask = async (who: SupabaseClient, fn: string, userId: string | null = null) => (await who.rpc(fn, { p_agency_id: ALPHA, p_cohort_id: null, p_user_id: userId })) as { data: Figures; error: { message: string } | null };
  const ids = (r: { data: Figures }) => (r.data?.each ?? []).map((e) => e.userId);

  const all = await ask(a, "training_status");
  check("agency admin gets every trainee's figures", !all.error && ids(all).includes(trainee1) && ids(all).includes(trainee2), all.error?.message);
  check("FTO gets only their own trainees'", (await ask(f, "training_report")).data?.people === 1 && ids(await ask(f, "training_status")).join() === trainee1);
  check("a trainee gets their own, and only when they ask for them", ids(await ask(t, "training_status", trainee1)).join() === trainee1 && ids(await ask(t, "training_status")).length === 0 && ids(await ask(t, "training_status", trainee2)).length === 0 && (await ask(t2, "training_report", trainee1)).data?.people === 0);
  check("another agency, the platform admin and visitors get none", (await Promise.all([b, p, anon].flatMap((who) => [ask(who, "training_report"), ask(who, "training_status")]))).every((r) => r.error));
  check("review times and AI use are for admins", !(await a.rpc("review_speed", { p_agency_id: ALPHA })).error && !(await a.rpc("ai_usage_report", { p_agency_id: ALPHA })).error && (await Promise.all([f, t, b].flatMap((who) => [who.rpc("review_speed", { p_agency_id: ALPHA }), who.rpc("ai_usage_report", { p_agency_id: ALPHA })]))).every((r) => r.error));
  const use = await p.rpc("ai_usage_report", { p_agency_id: ALPHA });
  check("the platform admin sees what AI cost, not who used it", !use.error && (use.data as { people: unknown }).people === null, use.error?.message);

  // Support access
  const look = (who: SupabaseClient, section = "people") => who.rpc("support_read", { p_agency_id: ALPHA, p_section: section });
  const grant = { agency_id: ALPHA, platform_admin_id: creds.users.platform_admin.id, granted_by: creds.users.alpha_admin.id, reason: "rls check", expires_at: new Date(Date.now() + 600_000).toISOString() };
  check("support sees nothing unless it's let in", Boolean((await look(p)).error));
  check("only an agency's own admin lets support in", (await Promise.all([f, t, b, p].map((who) => who.from("support_access_grants").insert(grant)))).every((r) => r.error));
  check("for a week at most, and only support", Boolean((await a.from("support_access_grants").insert({ ...grant, expires_at: new Date(Date.now() + 8 * 86_400_000).toISOString() })).error) && Boolean((await a.from("support_access_grants").insert({ ...grant, platform_admin_id: creds.users.alpha_fto.id })).error) && Boolean((await a.from("support_access_grants").insert({ ...grant, created_at: new Date(Date.now() + 86_400_000).toISOString() })).error));
  const given = await a.from("support_access_grants").insert(grant).select("id").single();
  check("the admin lets them in", !given.error, given.error?.message);
  const seen = await look(p);
  check("then they see who's in the agency", !seen.error && (seen.data as unknown[]).length >= 4, seen.error?.message);
  check("but no table opens", (await count(p.from("cohorts").select("id").eq("agency_id", ALPHA))) + (await count(p.from("modules").select("id").eq("agency_id", ALPHA))) + (await count(p.from("submissions").select("id").eq("agency_id", ALPHA))) + (await count(p.from("memberships").select("id").eq("agency_id", ALPHA).neq("role", "admin"))) === 0);
  const log = await a.rpc("support_access_overview", { p_agency_id: ALPHA });
  check("the admin sees that they looked", !log.error && (log.data as { log: { target: string }[] }).log[0]?.target === "people", log.error?.message);
  check("nobody else does, and nobody can change the log", Boolean((await f.rpc("support_access_overview", { p_agency_id: ALPHA })).error) && Boolean((await p.from("support_access_log").delete().eq("agency_id", ALPHA)).error) && Boolean((await a.from("support_access_log").delete().eq("agency_id", ALPHA)).error));
  if (given.data) {
    const ended = await a.from("support_access_grants").update({ revoked_at: new Date().toISOString() }).eq("id", given.data.id).select("id");
    check("ending it works at once, for good", ended.data?.length === 1 && Boolean((await look(p)).error) && Boolean((await a.from("support_access_grants").update({ revoked_at: null }).eq("id", given.data.id)).error), ended.error?.message);
  }
}

console.log("Email notices");
{
  const [t, t2] = [await as("alpha_trainee1"), await as("alpha_trainee2")];
  const anon = createClient(url, key, { auth: { persistSession: false } });
  const [trainee1, trainee2] = [creds.users.alpha_trainee1.id, creds.users.alpha_trainee2.id];
  // The app inserts a row the first time and updates it after, as here.
  const had = (await count(t.from("notice_settings").select("user_id").eq("user_id", trainee1))) > 0;
  const choice = { new_work: false, reviews: true, summary: true, updated_at: new Date().toISOString() };
  const saved = had ? await t.from("notice_settings").update(choice).eq("user_id", trainee1).select("new_work") : await t.from("notice_settings").insert({ user_id: trainee1, ...choice }).select("new_work");
  check("someone chooses their own emails", !saved.error && saved.data?.[0]?.new_work === false, saved.error?.message);
  check("nobody else sees their choices", (await count(t2.from("notice_settings").select("user_id").eq("user_id", trainee1))) === 0);
  const theirs = await t2.from("notice_settings").insert({ user_id: trainee1, new_work: true });
  const moved = await t.from("notice_settings").update({ user_id: trainee2 }).eq("user_id", trainee1).select("user_id");
  check("nobody changes someone else's, or moves their own to someone else", Boolean(theirs.error) && (Boolean(moved.error) || (moved.data ?? []).length === 0));
  check("what was sent is for the server only", (await Promise.all([t, anon].map((who) => who.from("notice_log").select("id")))).every((r) => Boolean(r.error) || (r.data ?? []).length === 0));
  await t.from("notice_settings").update({ new_work: true, updated_at: new Date().toISOString() }).eq("user_id", trainee1);
}

console.log("Demo requests");
{
  const [p, a, t] = [await as("platform_admin"), await as("alpha_admin"), await as("alpha_trainee1")];
  const anon = createClient(url, key, { auth: { persistSession: false } });
  const visitor = { name: "RLS Check", email: "rls-check@leta.test", agency: "RLS Check PD", network_hash: "rls-check-network" };
  check("visitors and signed-in people can't write a request themselves", (await Promise.all([anon, a, p].map((who) => who.from("demo_requests").insert(visitor)))).every((r) => Boolean(r.error)));
  check("nobody but platform admins reads them", (await Promise.all([anon, a, t].map((who) => who.from("demo_requests").select("id")))).every((r) => Boolean(r.error) || (r.data ?? []).length === 0));
  check("platform admins read them", !(await p.from("demo_requests").select("id").limit(1)).error);
  const changed = await p.from("demo_requests").update({ email: "changed@leta.test" }).eq("network_hash", "rls-check-network");
  check("platform admins can't change what was asked, only how it's going", Boolean(changed.error));
}

console.log("Signed out");
{
  const anon = createClient(url, key, { auth: { persistSession: false } });
  const r = await anon.from("agencies").select("id");
  check("anonymous visitors can't read agencies", Boolean(r.error) || (r.data ?? []).length === 0);
  const m = await anon.from("memberships").select("id");
  check("anonymous visitors can't read memberships", Boolean(m.error) || (m.data ?? []).length === 0);
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
