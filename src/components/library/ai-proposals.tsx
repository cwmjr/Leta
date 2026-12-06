import Link from "next/link";
import { AlertTriangleIcon, CheckIcon, QuoteIcon, SparklesIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { acceptProposal, dismissProposal } from "@/app/a/[agency]/admin/library/proposal-actions";
import { createClient } from "@/lib/supabase/server";
import { PROPOSAL_KIND_LABELS, type ProposalKind } from "@/lib/library/proposals";
import { OBJECTIVE_KIND_LABELS, type ObjectiveKind } from "@/lib/library/types";
import { titleCase } from "@/lib/title-case";

type ProposalRow = {
  id: string;
  kind: ProposalKind;
  title: string;
  payload: Record<string, unknown>;
  source_document_id: string | null;
  source_quote: string;
  quote_verified: boolean;
};

/** Where each kind of proposal is accepted. */
export const PROPOSAL_PAGES: Record<ProposalKind, { path: string; label: string }> = {
  category: { path: "/categories", label: "Categories and events" },
  event_tag: { path: "/categories", label: "Categories and events" },
  objective: { path: "/objectives", label: "Objectives" },
  procedure: { path: "/procedures", label: "Procedures" },
  policy_rule: { path: "/policy-rules", label: "Policy rules" },
  field_guidance: { path: "/forms", label: "Forms" },
};

function Details({ p, forms }: { p: ProposalRow; forms: Map<string, string> }) {
  const v = p.payload;
  const text = (key: string) => (typeof v[key] === "string" ? (v[key] as string) : "");
  const list = (key: string) => (Array.isArray(v[key]) ? (v[key] as string[]) : []);
  switch (p.kind) {
    case "category":
      return text("description") ? <p>{text("description")}</p> : null;
    case "event_tag":
      return (
        <p>
          <code className="rounded bg-muted px-1 text-xs">{text("key")}</code> {text("description")}
        </p>
      );
    case "objective":
      return (
        <p>
          {OBJECTIVE_KIND_LABELS[text("kind") as ObjectiveKind] ?? text("kind")}
          {text("category_name") && ` · ${text("category_name")}`}
          {text("description") && ` · ${text("description")}`}
        </p>
      );
    case "procedure": {
      const steps = (Array.isArray(v.steps) ? v.steps : []) as { text: string; required: boolean }[];
      return (
        <div className="space-y-1">
          {(text("category_name") || text("description")) && <p>{[text("category_name"), text("description")].filter(Boolean).join(" · ")}</p>}
          <ol className="list-decimal space-y-0.5 pl-5">
            {steps.map((s, i) => (
              <li key={i}>
                {s.text}
                {!s.required && <span className="text-muted-foreground"> (optional)</span>}
              </li>
            ))}
          </ol>
        </div>
      );
    }
    case "policy_rule": {
      const categories = list("category_names");
      const events = list("event_keys").map((k) => k.replace(/_/g, " "));
      const appliesTo = `${categories.length ? `${categories.join(" or ")} calls` : "any call"}${events.length ? ` with ${events.join(" and ")}` : ""}`;
      const requires = [...list("form_ids").map((id) => forms.get(id) ?? "a form"), ...list("procedure_titles")];
      return (
        <div className="space-y-1">
          <p>
            <span className="font-medium">Applies to</span> {appliesTo}. <span className="font-medium">Requires</span> {requires.join(" and ")}.
          </p>
          {text("description") && <p className="text-muted-foreground">{text("description")}</p>}
        </div>
      );
    }
    case "field_guidance":
      return <p>{text("guidance")}</p>;
  }
}

/**
 * What AI proposed from the agency's documents for this part of the library, to accept or dismiss
 * where it will live. Nothing when there's nothing waiting.
 */
export async function AiProposals({ slug, agencyId, kinds }: { slug: string; agencyId: string; kinds: ProposalKind[] }) {
  const supabase = await createClient();
  const [{ data: proposals }, { data: docs }, { data: forms }, { count: before }] = await Promise.all([
    supabase.from("ai_proposals").select("id, kind, title, payload, source_document_id, source_quote, quote_verified").eq("agency_id", agencyId).eq("status", "pending").in("kind", kinds).order("created_at"),
    supabase.from("standards_documents").select("id, title").eq("agency_id", agencyId),
    supabase.from("department_forms").select("id, name").eq("agency_id", agencyId),
    // Objectives, procedures and rules refer to categories and events, which come first.
    kinds.includes("category")
      ? Promise.resolve({ count: 0 })
      : supabase.from("ai_proposals").select("id", { count: "exact", head: true }).eq("agency_id", agencyId).eq("status", "pending").in("kind", ["category", "event_tag"]),
  ]);
  const pending = (proposals ?? []) as ProposalRow[];
  if (!pending.length) return null;
  const docTitles = new Map((docs ?? []).map((d) => [d.id as string, d.title as string]));
  const formNames = new Map((forms ?? []).map((f) => [f.id as string, f.name as string]));
  const base = `/a/${slug}/admin/library`;
  return (
    <section aria-labelledby={`proposals-${kinds[0]}`} className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
      <div className="space-y-1">
        <h2 id={`proposals-${kinds[0]}`} className="flex items-center gap-2 font-semibold">
          <SparklesIcon className="size-4 text-primary" aria-hidden />
          Suggested by AI ({pending.length})
        </h2>
        <p className="text-sm text-muted-foreground">
          From your documents, each with the passage it&apos;s based on. Nothing is added until you accept it, and you can change it afterwards.
          {(before ?? 0) > 0 && (
            <>
              {" "}
              Accept the suggested{" "}
              <Link href={`${base}/categories`} className="underline">
                categories and events
              </Link>{" "}
              first: these use them.
            </>
          )}
        </p>
      </div>
      {kinds.map((kind) => {
        const items = pending.filter((p) => p.kind === kind);
        if (!items.length) return null;
        return (
          <div key={kind} className="space-y-2">
            {kinds.length > 1 && <h3 className="text-sm font-medium text-muted-foreground">{titleCase(PROPOSAL_KIND_LABELS[kind])}</h3>}
            <ul className="space-y-2">
              {items.map((p) => (
                <li key={p.id} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
                  <div className="flex flex-wrap items-start gap-2">
                    <p className="min-w-0 flex-1 font-medium">{p.title}</p>
                    <ConfirmActionButton label={`Accept ${p.title}`} action={acceptProposal.bind(null, slug, p.id)} variant="default">
                      <CheckIcon aria-hidden />
                      Accept
                    </ConfirmActionButton>
                    <ConfirmActionButton label={`Dismiss ${p.title}`} action={dismissProposal.bind(null, slug, p.id)} variant="ghost">
                      Dismiss
                    </ConfirmActionButton>
                  </div>
                  <Details p={p} forms={formNames} />
                  {p.source_quote && (
                    <figure className="rounded-lg border-l-2 bg-muted/40 py-2 pr-2 pl-3">
                      <blockquote className="flex gap-2 text-muted-foreground">
                        <QuoteIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                        <span>{p.source_quote}</span>
                      </blockquote>
                      <figcaption className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {p.source_document_id ? (docTitles.get(p.source_document_id) ?? "Deleted document") : "No document cited"}
                        {!p.quote_verified && (
                          <Badge variant="destructive">
                            <AlertTriangleIcon aria-hidden />
                            Quote not found in the document. Check it before accepting.
                          </Badge>
                        )}
                      </figcaption>
                    </figure>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
