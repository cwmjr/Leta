import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { DepartmentForm, FormField, FormPage, FormVersion } from "./types";
import { LIBRARY_BUCKET } from "./storage";

type Db = Pick<Awaited<ReturnType<typeof createClient>>, "storage">;

const FORM_COLUMNS = "id, agency_id, name, code, description, policy_document_id, current_version_id, archived_at, created_at";
const VERSION_COLUMNS =
  "id, agency_id, form_id, version_no, status, source_path, source_kind, source_file_name, pages, render_dpi, layout_source, published_at, created_at, updated_at";
const FIELD_COLUMNS =
  "id, key, label, field_type, options, page, x, y, w, h, font_size, max_length, tab_order, required, guidance, grading_method, points";

export async function getForm(agencyId: string, formId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("department_forms")
    .select(FORM_COLUMNS)
    .eq("id", formId)
    .eq("agency_id", agencyId)
    .maybeSingle();
  return data as DepartmentForm | null;
}

export async function getVersions(formId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("form_versions")
    .select(`${VERSION_COLUMNS}, form_fields(count)`)
    .eq("form_id", formId)
    .order("version_no", { ascending: false });
  return (data ?? []).map(({ form_fields, ...v }) => ({
    ...(v as unknown as FormVersion),
    fieldCount: (form_fields as unknown as { count: number }[])[0]?.count ?? 0,
  }));
}

/** A version with its fields (in tab order) and short-lived signed URLs for its page images. */
export async function getVersionWithFields(agencyId: string, formId: string, versionId: string) {
  const supabase = await createClient();
  const { data: version } = await supabase
    .from("form_versions")
    .select(VERSION_COLUMNS)
    .eq("id", versionId)
    .eq("form_id", formId)
    .eq("agency_id", agencyId)
    .maybeSingle();
  if (!version) return null;
  const v = version as FormVersion;

  const [{ data: fields }, pages] = await Promise.all([
    supabase.from("form_fields").select(FIELD_COLUMNS).eq("form_version_id", v.id).order("tab_order"),
    signPages(v.pages),
  ]);
  return {
    version: v,
    fields: (fields ?? []).map((f) => ({ ...f, font_size: f.font_size === null ? null : Number(f.font_size), points: Number(f.points) })) as FormField[],
    pages,
  };
}

export type SignedPage = FormPage & { url: string };

export async function signPages(pages: FormPage[], expiresIn = 60 * 60, db?: Db): Promise<SignedPage[]> {
  const supabase = db ?? (await createClient());
  const { data } = await supabase.storage.from(LIBRARY_BUCKET).createSignedUrls(
    pages.map((p) => p.path),
    expiresIn,
  );
  const byPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return pages.map((p) => ({ ...p, url: byPath.get(p.path) ?? "" }));
}
