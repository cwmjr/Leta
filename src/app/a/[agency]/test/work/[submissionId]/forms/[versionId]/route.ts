import sharp from "sharp";
import { fillForm, type BlankForm } from "@/lib/forms/fill-pdf";
import { isUuid } from "@/lib/learn/store";
import { LIBRARY_BUCKET, safeFileName } from "@/lib/library/storage";
import type { FormField, FormPage } from "@/lib/library/types";
import { getSubmission, listHandedIn, peopleNames } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";

const refuse = (status: number, message: string) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/**
 * A form as the trainee filled it in, as a PDF. For whoever may read the work: row-level security decides, so
 * it's the trainee, their FTO and their agency's admins. Nothing about how it was scored is on it.
 */
export async function GET(request: Request, ctx: RouteContext<"/a/[agency]/test/work/[submissionId]/forms/[versionId]">) {
  const { agency: slug, submissionId, versionId } = await ctx.params;
  const { agency } = await requireMembership(slug);
  if (!isUuid(versionId)) return refuse(404, "That form isn't there.");
  const submission = await getSubmission(agency.id, submissionId);
  const handIns = await listHandedIn(agency.id, submission.id);
  const asked = new URL(request.url).searchParams.get("v");
  const handedIn = handIns.find((h) => String(h.version_no) === asked) ?? handIns[0];
  const filled = Object.values(handedIn?.work.tasks ?? {}).flatMap((r) => (r.type === "forms" ? r.forms : [])).find((f) => f.versionId === versionId);
  if (!handedIn || !filled) return refuse(404, "That form wasn't handed in.");

  const supabase = await createClient();
  const [{ data: version }, { data: fields }, names] = await Promise.all([
    supabase.from("form_versions").select("source_path, source_kind, pages, form:department_forms!form_versions_agency_id_form_id_fkey(name)").eq("agency_id", agency.id).eq("id", versionId).maybeSingle(),
    supabase.from("form_fields").select("key, label, field_type, options, page, x, y, w, h, font_size").eq("agency_id", agency.id).eq("form_version_id", versionId).order("tab_order").limit(1000),
    peopleNames([submission.user_id]),
  ]);
  if (!version) return refuse(404, "That form isn't there.");
  const { source_path, source_kind, pages, form } = version as unknown as { source_path: string; source_kind: "pdf" | "image"; pages: FormPage[]; form: { name: string } | null };

  const read = async (path: string) => {
    const { data, error } = await supabase.storage.from(LIBRARY_BUCKET).download(path);
    if (error || !data) throw new Error(`Couldn't read ${path}: ${error?.message ?? "it's empty"}`);
    return new Uint8Array(await data.arrayBuffer());
  };
  // Turns photos the way they were taken, as browsers do.
  const pictures = async (): Promise<BlankForm> => ({
    images: await Promise.all(pages.map(async (p) => ({ bytes: new Uint8Array(await sharp(await read(p.path)).rotate().flatten({ background: "#ffffff" }).png().toBuffer()), type: "png" as const }))),
  });

  const name = form?.name ?? "Form";
  const who = names.get(submission.user_id) ?? "Trainee";
  const fill = (blank: BlankForm) =>
    fillForm({
      blank,
      fields: ((fields ?? []) as unknown as FormField[]).map((f) => ({ ...f, x: Number(f.x), y: Number(f.y), w: Number(f.w), h: Number(f.h), font_size: f.font_size === null ? null : Number(f.font_size) })),
      values: filled.values,
      title: `${name}, ${who}`,
      footer: `Training copy. Not an official record. Filled in by ${who}.`,
    });
  let file: Uint8Array;
  try {
    file = source_kind === "pdf" ? await fill({ pdf: await read(source_path) }) : await fill(await pictures());
  } catch (error) {
    if (source_kind !== "pdf") throw error;
    // Some PDFs are locked or damaged. The pictures of their pages always work.
    console.warn("Couldn't write on a form's own PDF, so its page images are used", error);
    file = await fill(await pictures());
  }
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeFileName(`${name} ${who}`)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
