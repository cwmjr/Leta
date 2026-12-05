import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AlertTriangleIcon, PencilIcon, PlusIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { LawText } from "@/components/law/law-text";
import { QuotedList, SourceQuote } from "@/components/law/quoted-list";
import { closedBook } from "@/components/scenario/closed-book";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { getSection } from "@/lib/law/queries";
import { elementsTextChanged, getTrainingStatute } from "@/lib/law/training";
import { requireMembership } from "@/lib/tenant/guards";
import { addStatutes } from "../../../admin/library/(law)/training-set/actions";

export const metadata: Metadata = { title: "Section" };

type Props = PageProps<"/a/[agency]/law/sections/[sectionId]">;

export default function SectionPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, sectionId } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  const closed = await closedBook(slug, agency.id, user.id, "library");
  if (closed) return closed;
  const section = await getSection(sectionId);
  // Someone in two agencies can read both agencies' private law, but not through the wrong one.
  if (section.agency_id !== null && section.agency_id !== agency.id) notFound();
  const training = await getTrainingStatute(agency.id, section.id);
  const isAdmin = membership.role === "admin";
  // An admin can also verify that a section needs no elements; then only its text is shown.
  const verified = training?.elements_status === "verified" && (training.elements.length > 0 || training.degrees.length > 0 || training.note) ? training : null;
  const changed = verified ? elementsTextChanged(verified, section.body_hash) : false;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={isAdmin ? `/a/${slug}/admin/library/law/${section.source.id}` : `/a/${slug}/law`} className="text-muted-foreground hover:underline">
          ← {isAdmin ? section.source.title : "Law"}
        </Link>
      </p>
      <PageHeader
        title={`${section.citation}${section.heading ? ` ${section.heading}` : ""}`}
        description={[section.source.title, ...section.path].join(" › ")}
        actions={
          isAdmin &&
          (training ? (
            <Link href={`/a/${slug}/admin/library/training-set/${section.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <PencilIcon aria-hidden />
              Edit elements
            </Link>
          ) : (
            !section.removed_at && (
              <ConfirmActionButton label="Add to training set" action={addStatutes.bind(null, slug, [section.id])} variant="default">
                <PlusIcon aria-hidden />
                Add to training set
              </ConfirmActionButton>
            )
          ))
        }
      />
      <div className="max-w-3xl space-y-8">
        {(!training || section.removed_at) && (
          <div className="flex flex-wrap gap-2">
            {!training && <Badge variant="secondary">Outside your agency&apos;s training set</Badge>}
            {section.removed_at && <Badge variant="destructive">No longer in the latest version of the code</Badge>}
          </div>
        )}
        {verified && (
          <section className="space-y-4 rounded-xl border bg-card p-4" aria-labelledby="elements-title">
            {changed && (
              <p className="flex items-start gap-2 text-sm text-destructive">
                <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                The statute changed after these were verified. Rely on the text below until your agency updates them.
              </p>
            )}
            {verified.elements.length > 0 && (
              <div className="space-y-2">
                <h2 id="elements-title" className="font-medium">
                  What you must be able to show
                </h2>
                <QuotedList items={verified.elements} />
              </div>
            )}
            {verified.degrees.length > 0 && (
              <div className="space-y-2">
                <h2 className="font-medium">Degrees</h2>
                <ul className="space-y-2 text-sm">
                  {verified.degrees.map((d) => (
                    <li key={d.id}>
                      <span className="font-medium">{d.degree}</span>
                      {d.when && `: ${d.when}`}
                      <SourceQuote quote={d.quote} verified={d.quote_verified} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {verified.note && (
              <div className="space-y-1">
                <h2 className="font-medium">From your agency</h2>
                <p className="text-sm whitespace-pre-line">{verified.note}</p>
              </div>
            )}
          </section>
        )}
        <section aria-labelledby="text-title">
          <h2 id="text-title" className="mb-3 font-medium">
            Text of the section
          </h2>
          <LawText body={section.body} />
          {(section.source.version_label || section.source.effective_on) && (
            <p className="mt-6 text-xs text-muted-foreground">
              {[section.source.version_label, section.source.effective_on && `current through ${new Date(`${section.source.effective_on}T00:00:00`).toLocaleDateString("en-US", { dateStyle: "long" })}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </section>
      </div>
    </>
  );
}
