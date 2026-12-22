import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRightIcon, ClipboardListIcon, VideoIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { StepCard, StepPage } from "@/components/build/step-page";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { listVideos } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { createForm } from "../../admin/library/forms/actions";
import { FormDetailsDialog } from "../../admin/library/forms/form-details-dialog";
import { recordFootage } from "../../admin/library/footage/actions";
import { UploadFootageForm } from "../../admin/library/footage/footage-forms";

export const metadata: Metadata = { title: "Footage and Forms" };

export default function MaterialsStepPage({ params }: PageProps<"/a/[agency]/build/materials">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

const minutes = (s: number | null) => (s == null ? null : s < 60 ? `${s} sec` : `${Math.round(s / 60)} min`);

async function Content({ params }: Pick<PageProps<"/a/[agency]/build/materials">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const [videos, { data: forms }, { data: docs }] = await Promise.all([
    listVideos(agency.id),
    supabase.from("department_forms").select("id, name, code, archived_at, current_version_id").eq("agency_id", agency.id).is("archived_at", null).order("name"),
    supabase.from("standards_documents").select("id, title").eq("agency_id", agency.id).order("title"),
  ]);
  const library = `/a/${slug}/admin/library`;

  return (
    <StepPage
      agencyId={agency.id}
      slug={slug}
      current="materials"
      description="Optional. Body-cam footage makes tests feel like real calls, and your own forms let trainees practice on the real thing. You can skip this and come back."
    >
      <StepCard id="footage-title" title="Body-Cam Footage" note="Only footage cleared for training. Tests can also use a YouTube video instead.">
        <UploadFootageForm agencyId={agency.id} record={recordFootage.bind(null, slug)} />
        {videos.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {videos.slice(0, 6).map((v) => (
              <li key={v.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <VideoIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{v.title}</span>
                {minutes(v.duration_seconds) && <span className="text-xs text-muted-foreground">{minutes(v.duration_seconds)}</span>}
                {!v.ai_processing_allowed && <Badge variant="outline">Notes not used for drafting</Badge>}
              </li>
            ))}
          </ul>
        )}
        {videos.length > 0 && (
          <Link href={`${library}/footage`} className="inline-flex items-center gap-1 text-sm underline underline-offset-4">
            {videos.length > 6 ? `All ${videos.length} videos` : "Change titles, notes and who may watch"}
          </Link>
        )}
      </StepCard>

      <StepCard id="forms-title" title="Your Forms" note="Upload a form's PDF once; Elassan finds its fields, and trainees fill it in on screen.">
        {(forms ?? []).length > 0 && (
          <ul className="divide-y rounded-lg border">
            {(forms ?? []).map((f) => (
              <li key={f.id}>
                <Link href={`${library}/forms/${f.id}`} className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-accent/40">
                  <ClipboardListIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {f.name}
                    {f.code && <span className="font-normal text-muted-foreground"> · {f.code}</span>}
                  </span>
                  {!f.current_version_id && <Badge variant="outline">Not published</Badge>}
                  <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <FormDetailsDialog action={createForm.bind(null, slug)} documents={docs ?? []} />
          {(forms ?? []).length === 0 && <span className="text-sm text-muted-foreground">No forms yet.</span>}
          <Link href={`${library}/forms`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            All forms
          </Link>
        </div>
      </StepCard>
    </StepPage>
  );
}
