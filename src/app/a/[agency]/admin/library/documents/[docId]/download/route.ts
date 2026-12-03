import { NextResponse, type NextRequest } from "next/server";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { LIBRARY_BUCKET } from "@/lib/library/storage";

// Short-lived signed link to one of the agency's documents. Storage policies check membership
// again when the link is created.
export async function GET(_request: NextRequest, ctx: RouteContext<"/a/[agency]/admin/library/documents/[docId]/download">) {
  const { agency: slug, docId } = await ctx.params;
  const { agency } = await requireMembership(slug);
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("standards_documents")
    .select("storage_path, file_name")
    .eq("id", docId)
    .eq("agency_id", agency.id)
    .maybeSingle();
  if (!doc) return new NextResponse("Not found", { status: 404 });

  const { data, error } = await supabase.storage
    .from(LIBRARY_BUCKET)
    .createSignedUrl(doc.storage_path, 60, { download: doc.file_name });
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 303 });
}
