"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { aiErrorMessage } from "@/lib/ai/gateway";
import { PROPOSAL_ORDER, type ProposalKind } from "@/lib/library/proposals";
import { ProposalInputError, runLibraryProposals, setUpNextParts, type SetUpProgress } from "@/lib/library/propose";
import { flowchartFromSteps } from "@/lib/procedures/flowchart";
import type { ProcedureStep } from "@/lib/library/types";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage } from "@/lib/validation";

const libraryPath = (slug: string) => `/a/${slug}/admin/library`;

/** Reads the chosen documents with AI and stores what it proposes for review. */
export async function proposeSetup(slug: string, documentIds: string[]): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const ids = z.array(z.uuid()).min(1, "Choose at least one document.").max(50).safeParse(documentIds);
  if (!ids.success) return { ok: false, message: ids.error.issues[0]?.message };
  const supabase = await createClient();
  try {
    const result = await runLibraryProposals(supabase, agency, user.id, ids.data);
    revalidatePath(libraryPath(slug), "layout");
    return {
      ok: true,
      message: result.total
        ? `AI proposed ${result.total} item${result.total === 1 ? "" : "s"} for you to review.`
        : "AI didn't find anything new to propose in those documents.",
    };
  } catch (error) {
    revalidatePath(libraryPath(slug), "layout");
    if (error instanceof ProposalInputError) return { ok: false, message: error.message };
    return { ok: false, message: aiErrorMessage(error, "AI couldn't finish reading the documents. Try again, or choose fewer documents.") };
  }
}

export type SetUpState = ActionState & Partial<SetUpProgress>;

/**
 * Reads the next few parts of a document and adds what AI found to the library. Call it until it's finished: a long
 * manual takes many requests, and each carries on from what's done.
 */
export async function setUpNext(slug: string, documentId: string): Promise<SetUpState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  if (!z.uuid().safeParse(documentId).success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  let progress: SetUpProgress;
  try {
    progress = await setUpNextParts(supabase, agency, user.id, documentId);
  } catch (error) {
    revalidatePath(`/a/${slug}`, "layout");
    if (error instanceof ProposalInputError) return { ok: false, message: error.message };
    return { ok: false, message: aiErrorMessage(error, "AI couldn't finish reading the document. Try again to carry on from where it stopped.") };
  }
  // What can't be added, a duplicate say, stays under AI suggestions; it doesn't stop the rest.
  const accepted = await acceptAllPending(slug);
  if (!progress.finished) return { ok: true, ...progress };
  if (progress.total === 1) return { ...accepted, ...progress };
  return { ok: true, message: `Set up from all ${progress.total} parts. ${await foundIn(supabase, agency.id, documentId)}`, ...progress };
}

/** "It found 14 categories, 210 objectives and 96 procedures." */
async function foundIn(supabase: Awaited<ReturnType<typeof createClient>>, agencyId: string, documentId: string): Promise<string> {
  const counts = await Promise.all(
    PROPOSAL_ORDER.map(async (kind) => {
      const { count } = await supabase.from("ai_proposals").select("id", { count: "exact", head: true }).eq("agency_id", agencyId).eq("source_document_id", documentId).eq("status", "accepted").eq("kind", kind);
      return count ? `${count} ${ADDED_WORDS[kind][count === 1 ? 0 : 1]}` : null;
    }),
  );
  const found = counts.filter((c) => c !== null);
  return found.length ? `It found ${found.length > 1 ? `${found.slice(0, -1).join(", ")} and ${found.at(-1)}` : found[0]}.` : "It found nothing to add.";
}

// Payload shapes written by buildProposalRows, checked again before they touch the library.
const payloads = {
  category: z.object({ name: z.string().min(1).max(80), description: z.string().max(2000) }),
  event_tag: z.object({ key: z.string().regex(/^[a-z0-9]+(_[a-z0-9]+)*$/).max(40), label: z.string().min(1).max(80), description: z.string().max(1000) }),
  objective: z.object({
    code: z.string().min(1).max(24),
    title: z.string().min(1).max(200),
    kind: z.enum(["report_writing", "form", "procedure", "statute", "case_law", "policy"]),
    description: z.string().max(4000),
    category_name: z.string().max(80),
  }),
  procedure: z.object({
    title: z.string().min(1).max(200),
    description: z.string().max(4000),
    category_name: z.string().max(80),
    steps: z.array(z.object({ text: z.string().min(1).max(1000), required: z.boolean(), note: z.string().max(2000) })).min(1).max(200),
  }),
  policy_rule: z.object({
    name: z.string().min(1).max(160),
    description: z.string().max(2000),
    category_names: z.array(z.string()),
    event_keys: z.array(z.string()),
    form_ids: z.array(z.uuid()),
    procedure_titles: z.array(z.string()),
  }),
  field_guidance: z.object({
    form_id: z.uuid(),
    form_name: z.string(),
    field_key: z.string(),
    field_label: z.string(),
    guidance: z.string().min(1).max(4000),
  }),
};

type Proposal = {
  id: string;
  kind: keyof typeof payloads;
  title: string;
  payload: unknown;
  source_document_id: string | null;
  source_quote: string;
  status: string;
};

const duplicate = (error: { code?: string } | null, what: string) =>
  error?.code === "23505" ? `${what} already exists in the library. Dismiss this proposal or rename it there.` : null;

/** Creates the proposed item in the library and marks the proposal accepted. */
export async function acceptProposal(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data } = await supabase
    .from("ai_proposals")
    .select("id, kind, title, payload, source_document_id, source_quote, status")
    .eq("id", id)
    .eq("agency_id", agency.id)
    .maybeSingle();
  const p = data as Proposal | null;
  if (!p || p.status !== "pending") return { ok: false, message: "That proposal was already handled." };

  /** The category's id, null when none is named, undefined when it isn't in the library (yet). */
  const categoryId = async (name: string): Promise<string | null | undefined> => {
    if (!name.trim()) return null;
    const { data: rows } = await supabase.from("categories").select("id, name").eq("agency_id", agency.id);
    return rows?.find((c) => c.name.toLowerCase() === name.trim().toLowerCase())?.id;
  };
  const categoryFirst = (name: string): ActionState => ({
    ok: false,
    message: `Accept or create the category "${name.trim()}" first. This ${p.kind === "procedure" ? "procedure" : "objective"} belongs to it.`,
  });

  let resultId: string | null = null;
  let message = `Added "${p.title}".`;

  switch (p.kind) {
    case "category": {
      const v = payloads.category.parse(p.payload);
      const { data: row, error } = await supabase
        .from("categories")
        .insert({ agency_id: agency.id, name: v.name, description: v.description })
        .select("id")
        .single();
      if (error || !row) return { ok: false, message: duplicate(error, `A category named "${v.name}"`) ?? dbErrorMessage(error, "Couldn't add the category.") };
      resultId = row.id;
      break;
    }
    case "event_tag": {
      const v = payloads.event_tag.parse(p.payload);
      const { data: row, error } = await supabase
        .from("event_tags")
        .insert({ agency_id: agency.id, key: v.key, label: v.label, description: v.description })
        .select("id")
        .single();
      if (error || !row) return { ok: false, message: duplicate(error, `An event with the key "${v.key}"`) ?? dbErrorMessage(error, "Couldn't add the event.") };
      resultId = row.id;
      break;
    }
    case "objective": {
      const v = payloads.objective.parse(p.payload);
      const category = await categoryId(v.category_name);
      if (category === undefined) return categoryFirst(v.category_name);
      const { data: row, error } = await supabase
        .from("objectives")
        .insert({
          agency_id: agency.id,
          code: v.code,
          title: v.title,
          description: v.description,
          kind: v.kind,
          category_id: category,
        })
        .select("id")
        .single();
      if (error || !row) return { ok: false, message: duplicate(error, `An objective with the code ${v.code}`) ?? dbErrorMessage(error, "Couldn't add the objective.") };
      resultId = row.id;
      break;
    }
    case "procedure": {
      const v = payloads.procedure.parse(p.payload);
      const category = await categoryId(v.category_name);
      if (category === undefined) return categoryFirst(v.category_name);
      const steps: ProcedureStep[] = v.steps.map((s) => ({ id: crypto.randomUUID().slice(0, 8), text: s.text, required: s.required, note: s.note }));
      const { data: row, error } = await supabase
        .from("procedures")
        .insert({
          agency_id: agency.id,
          title: v.title,
          description: v.description,
          category_id: category,
          steps,
          flowchart: flowchartFromSteps(steps),
          source_document_id: p.source_document_id,
          created_by: user.id,
        })
        .select("id")
        .single();
      if (error || !row) return { ok: false, message: duplicate(error, `A procedure titled "${v.title}"`) ?? dbErrorMessage(error, "Couldn't add the procedure.") };
      resultId = row.id;
      break;
    }
    case "policy_rule": {
      const v = payloads.policy_rule.parse(p.payload);
      const [{ data: cats }, { data: events }, { data: forms }, { data: procs }] = await Promise.all([
        supabase.from("categories").select("id, name").eq("agency_id", agency.id),
        supabase.from("event_tags").select("id, key").eq("agency_id", agency.id).in("key", v.event_keys.length ? v.event_keys : ["-"]),
        supabase.from("department_forms").select("id").eq("agency_id", agency.id).in("id", v.form_ids.length ? v.form_ids : [crypto.randomUUID()]),
        supabase.from("procedures").select("id, title").eq("agency_id", agency.id),
      ]);
      const find = <T extends Record<string, unknown>>(rows: T[] | null, field: keyof T, value: string) =>
        rows?.find((r) => String(r[field]).toLowerCase() === value.toLowerCase());
      const missing: string[] = [];
      const categoryIds = v.category_names.flatMap((n) => {
        const c = find(cats, "name", n);
        if (!c) missing.push(`category "${n}"`);
        return c ? [c.id as string] : [];
      });
      const eventIds = v.event_keys.flatMap((k) => {
        const e = find(events, "key", k);
        if (!e) missing.push(`event "${k}"`);
        return e ? [e.id as string] : [];
      });
      const procedureIds = v.procedure_titles.flatMap((t) => {
        const pr = find(procs, "title", t);
        if (!pr) missing.push(`procedure "${t}"`);
        return pr ? [pr.id as string] : [];
      });
      const formIds = (forms ?? []).map((f) => f.id as string);
      if (formIds.length < v.form_ids.length) missing.push("a form that has since been deleted");
      if (missing.length) {
        return { ok: false, message: `Accept or create these first: ${missing.join(", ")}. This rule needs them.` };
      }
      const { data: ruleId, error } = await supabase.rpc("save_policy_rule", {
        p_agency_id: agency.id,
        p_rule_id: null,
        p_name: v.name,
        p_description: v.description,
        p_source_document_id: p.source_document_id,
        p_source_quote: p.source_quote,
        p_active: true,
        p_category_ids: categoryIds,
        p_event_tag_ids: eventIds,
        p_form_ids: formIds,
        p_procedure_ids: procedureIds,
      });
      if (error || !ruleId) return { ok: false, message: duplicate(error, `A rule named "${v.name}"`) ?? dbErrorMessage(error, "Couldn't add the rule.") };
      resultId = ruleId as string;
      break;
    }
    case "field_guidance": {
      const v = payloads.field_guidance.parse(p.payload);
      // Published layouts can't change, so guidance goes into the form's draft (created if needed).
      const { data: draftId, error: draftError } = await supabase.rpc("create_form_draft", { p_form_id: v.form_id });
      if (draftError || !draftId) return { ok: false, message: dbErrorMessage(draftError, "Couldn't open a draft of that form.") };
      const { data: updated, error } = await supabase
        .from("form_fields")
        .update({ guidance: v.guidance })
        .eq("form_version_id", draftId)
        .eq("key", v.field_key)
        .select("id");
      if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't add the guidance.") };
      if (!updated?.length) return { ok: false, message: `The draft of ${v.form_name} no longer has the field "${v.field_label}".` };
      resultId = draftId as string;
      message = `Added guidance to the draft of ${v.form_name}. Publish the draft so trainees see it.`;
      break;
    }
  }

  const { error } = await supabase
    .from("ai_proposals")
    .update({ status: "accepted", result_id: resultId, decided_by: user.id, decided_at: new Date().toISOString() })
    .eq("id", p.id)
    .eq("status", "pending");
  if (error) console.error("ai_proposals update failed", error.message);
  revalidatePath(libraryPath(slug), "layout");
  return { ok: true, message };
}

export async function dismissProposal(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase
    .from("ai_proposals")
    .update({ status: "dismissed", decided_by: user.id, decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("agency_id", agency.id)
    .eq("status", "pending");
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't dismiss the proposal.") };
  revalidatePath(libraryPath(slug), "layout");
  return { ok: true, message: "Dismissed." };
}

const ADDED_WORDS: Record<ProposalKind, [string, string]> = {
  category: ["category", "categories"],
  event_tag: ["event", "events"],
  objective: ["objective", "objectives"],
  procedure: ["procedure", "procedures"],
  policy_rule: ["policy rule", "policy rules"],
  field_guidance: ["note on a form cell", "notes on form cells"],
};

/**
 * Accepts every waiting suggestion whose quote was found in its document, in the order the library needs them:
 * categories and events before the objectives, procedures and rules that name them. One whose quote wasn't found is
 * left for a person to check, and one that can't be added (a duplicate, say) stays waiting; the first reason is said.
 */
export async function acceptAllPending(slug: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data } = await supabase.from("ai_proposals").select("id, kind, quote_verified").eq("agency_id", agency.id).eq("status", "pending").order("created_at").limit(500);
  const rows = (data ?? []) as { id: string; kind: ProposalKind; quote_verified: boolean }[];
  const ready = rows.filter((r) => r.quote_verified).sort((a, b) => PROPOSAL_ORDER.indexOf(a.kind) - PROPOSAL_ORDER.indexOf(b.kind));
  const unchecked = rows.length - ready.length;
  // Not a failure: there's just nothing that can be accepted without a person looking first.
  if (!ready.length) return { ok: true, message: unchecked ? `${unchecked === 1 ? "One suggestion has a quote" : `${unchecked} suggestions have quotes`} that wasn't found in the document. Check ${unchecked === 1 ? "it" : "them"} under AI suggestions.` : "Nothing new to add." };

  const added = new Map<ProposalKind, number>();
  const failed: string[] = [];
  // One at a time, in order, since later ones need what earlier ones add.
  for (const r of ready) {
    const result = await acceptProposal(slug, r.id);
    if (result.ok) added.set(r.kind, (added.get(r.kind) ?? 0) + 1);
    else if (result.message) failed.push(result.message);
  }
  revalidatePath(`/a/${slug}`, "layout");
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const what = PROPOSAL_ORDER.filter((k) => added.has(k)).map((k) => plural(added.get(k)!, ...ADDED_WORDS[k]));
  return {
    ok: failed.length === 0,
    message: [
      what.length ? `Added ${what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what.at(-1)}` : what[0]} to your library.` : "Nothing was added.",
      failed.length ? `${plural(failed.length, "couldn't be added and is", "couldn't be added and are")} still waiting. ${failed.length === 1 ? "Why" : "The first one's reason"}: ${failed[0]}` : "",
      unchecked ? `${plural(unchecked, "has a quote", "have quotes")} that wasn't found in the document: check ${unchecked === 1 ? "it" : "them"} before accepting.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

export async function dismissAllPending(slug: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ai_proposals")
    .update({ status: "dismissed", decided_by: user.id, decided_at: new Date().toISOString() })
    .eq("agency_id", agency.id)
    .eq("status", "pending")
    .select("id");
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't dismiss the proposals.") };
  revalidatePath(libraryPath(slug), "layout");
  return { ok: true, message: `Dismissed ${data?.length ?? 0} proposal${data?.length === 1 ? "" : "s"}.` };
}
