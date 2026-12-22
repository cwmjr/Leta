import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { SidePanel } from "@/components/ui/side-panel";
import { OBJECTIVE_KIND_LABELS, type Category, type Objective, type Procedure } from "@/lib/library/types";
import { deleteCategory, updateCategory } from "../../admin/library/categories/actions";
import { EditCategoryDialog } from "../../admin/library/categories/category-forms";
import { deleteObjective, updateObjective } from "../../admin/library/objectives/actions";
import { ObjectiveDialog } from "../../admin/library/objectives/objective-forms";
import { deleteRule, saveRule } from "../../admin/library/policy-rules/actions";
import { RuleDialog, type RuleOptions } from "../../admin/library/policy-rules/rule-dialog";
import { RuleSummary, ruleInput, type Rule } from "../../admin/library/policy-rules/rules";

export type Found = {
  categories: Pick<Category, "id" | "name" | "description">[];
  objectives: Objective[];
  procedures: Pick<Procedure, "id" | "title" | "steps" | "category_id">[];
  rules: Rule[];
  options: RuleOptions;
};

/** What AI took from the policy: a tile for each kind, opening a panel on the right to check, change or delete it. */
export function WhatWeFound({ slug, found: { categories, objectives, procedures, rules, options } }: { slug: string; found: Found }) {
  const library = `/a/${slug}/admin/library`;
  const inCategory = (id: string | null) => categories.find((c) => c.id === id)?.name;
  return (
    <ul className="grid grid-cols-2 gap-2">
      <Tile title="Categories" one="category" many="categories" count={categories.length} description="The kinds of calls your training is organized by." href={`${library}/categories`}>
        {categories.map((c) => (
          <Item
            key={c.id}
            actions={
              <>
                <EditCategoryDialog action={updateCategory.bind(null, slug, c.id)} name={c.name} description={c.description} />
                <ConfirmActionButton
                  label={`Delete ${c.name}`}
                  confirm={`Delete Category "${c.name}"? Objectives and procedures in it become uncategorized, and policy rules stop matching it.`}
                  action={deleteCategory.bind(null, slug, c.id)}
                />
              </>
            }
          >
            <p className="font-medium">{c.name}</p>
            {c.description && <p className="text-muted-foreground">{c.description}</p>}
          </Item>
        ))}
      </Tile>

      <Tile title="Objectives" one="objective" many="objectives" count={objectives.length} description="What trainees must be able to do." href={`${library}/objectives`}>
        {objectives.map((o) => (
          <Item
            key={o.id}
            actions={
              <>
                <ObjectiveDialog action={updateObjective.bind(null, slug, o.id)} categories={categories} objective={o} />
                <ConfirmActionButton label={`Delete ${o.code}`} confirm={`Delete Objective ${o.code}?`} action={deleteObjective.bind(null, slug, o.id)} />
              </>
            }
          >
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{o.code}</span>
              {inCategory(o.category_id) && ` · ${inCategory(o.category_id)}`}
            </p>
            <p className="font-medium">{o.title}</p>
            {o.description && <p className="text-muted-foreground">{o.description}</p>}
            <Badge variant="secondary">{OBJECTIVE_KIND_LABELS[o.kind]}</Badge>
          </Item>
        ))}
      </Tile>

      <Tile title="Procedures" one="procedure" many="procedures" count={procedures.length} description="Step by step, from your policy." href={`${library}/procedures`}>
        {procedures.map((p) => (
          <Item
            key={p.id}
            actions={
              <Link href={`${library}/procedures/${p.id}`} aria-label={`Edit ${p.title}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Edit
              </Link>
            }
          >
            <p className="font-medium">{p.title}</p>
            {inCategory(p.category_id) && <p className="text-xs text-muted-foreground">{inCategory(p.category_id)}</p>}
            <details>
              <summary className="cursor-pointer text-muted-foreground">
                {p.steps.length} {p.steps.length === 1 ? "step" : "steps"}
              </summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                {p.steps.map((s) => (
                  <li key={s.id}>{s.text}</li>
                ))}
              </ol>
            </details>
          </Item>
        ))}
      </Tile>

      <Tile title="Policy Rules" one="policy rule" many="policy rules" count={rules.length} description="When your policy requires a form or a procedure." href={`${library}/policy-rules`}>
        {rules.map((r) => (
          <Item
            key={r.id}
            actions={
              <>
                <RuleDialog save={saveRule.bind(null, slug, r.id)} options={options} initial={ruleInput(r)} />
                <ConfirmActionButton label={`Delete ${r.name}`} confirm={`Delete Rule "${r.name}"?`} action={deleteRule.bind(null, slug, r.id)} />
              </>
            }
          >
            <p className="font-medium">
              {r.name} {!r.active && <Badge variant="outline">Off</Badge>}
            </p>
            <RuleSummary rule={r} options={options} />
          </Item>
        ))}
      </Tile>
    </ul>
  );
}

type TileProps = { title: string; one: string; many: string; count: number; description: string; href: string; children: React.ReactNode };

function Tile({ title, one, many, count, description, href, children }: TileProps) {
  return (
    <li>
      <SidePanel
        title={title}
        description={description}
        triggerClassName="flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left outline-none hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50"
        trigger={
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-2xl font-semibold tabular-nums">{count}</span>
              <span className="text-sm text-muted-foreground">{count === 1 ? one : many}</span>
            </span>
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </>
        }
        footer={
          <Link href={href} className={buttonVariants({ variant: "outline" })}>
            Add or manage {many}
          </Link>
        }
      >
        {count === 0 ? <p className="p-4 text-muted-foreground">None yet. Upload a policy document and they&apos;ll show here.</p> : <ul className="divide-y">{children}</ul>}
      </SidePanel>
    </li>
  );
}

function Item({ actions, children }: { actions: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 px-4 py-3">
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
      <div className="flex shrink-0 items-center">{actions}</div>
    </li>
  );
}
