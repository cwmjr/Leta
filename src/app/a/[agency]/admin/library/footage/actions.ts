"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { isUuid } from "@/lib/learn/store";
import { isInFolder } from "@/lib/library/storage";
import { FOOTAGE_BUCKET, FOOTAGE_MIME_TYPES } from "@/lib/scenarios/footage";
import type { PlayableVideo } from "@/lib/scenarios/types";
import { footageLink } from "@/lib/scenarios/workspace";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage } from "@/lib/validation";

const RELOAD: ActionState = { ok: false, message: "Reload the page and try again." };
const refresh = (slug: string) => revalidatePath(`/a/${slug}`, "layout");

const details = z.object({
  title: z.string().trim().min(1, "Name the video.").max(160),
  description: z.string().trim().max(2_000),
  aiAllowed: z.boolean(),
  deleteAfter: z.iso.date().nullable(),
});
const upload = details.extend({
  path: z.string().max(400),
  fileName: z.string().min(1).max(255),
  mimeType: z.enum(FOOTAGE_MIME_TYPES),
  duration: z.number().min(0).max(1_000_000).nullable(),
  attested: z.literal(true, "Confirm that the video is cleared for training."),
});
export type FootageDetails = z.input<typeof details>;
export type FootageUpload = z.input<typeof upload>;

/** Adds a video to the library once its file has arrived. The size is read from storage, not from the browser. */
export async function recordFootage(slug: string, input: FootageUpload): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = upload.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const v = parsed.data;
  if (!isInFolder(v.path, agency.id)) return RELOAD;
  const supabase = await createClient();
  const at = v.path.lastIndexOf("/");
  const { data: files } = await supabase.storage.from(FOOTAGE_BUCKET).list(v.path.slice(0, at), { limit: 10 });
  const file = files?.find((f) => f.name === v.path.slice(at + 1));
  const size = Number(file?.metadata?.size);
  if (!size) return { ok: false, message: "The file didn't arrive. Upload it again." };
  const { data, error } = await supabase
    .from("video_assets")
    .insert({
      agency_id: agency.id,
      title: v.title,
      description: v.description,
      storage_path: v.path,
      file_name: v.fileName,
      mime_type: v.mimeType,
      size_bytes: size,
      duration_seconds: v.duration === null ? null : Math.round(v.duration * 100) / 100,
      ai_processing_allowed: v.aiAllowed,
      delete_after: v.deleteAfter,
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, message: dbErrorMessage(error, "The file arrived, but it couldn't be added to your library.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "footage.added", targetType: "video", targetId: data.id, details: { title: v.title, attested: true } });
  refresh(slug);
  return { ok: true, message: "Added. You can use it in scenarios now." };
}

export async function saveFootage(slug: string, id: string, input: FootageDetails): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = details.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  if (!isUuid(id)) return RELOAD;
  const { aiAllowed, deleteAfter, ...rest } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.from("video_assets").update({ ...rest, ai_processing_allowed: aiAllowed, delete_after: deleteAfter }).eq("id", id).eq("agency_id", agency.id).select("title");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't save the video's details.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "footage.changed", targetType: "video", targetId: id, details: { title: data[0].title, ai_processing_allowed: aiAllowed, delete_after: deleteAfter } });
  refresh(slug);
  return { ok: true, message: "Saved." };
}

/** Deletes the file first: a row without a file is easy to see and fix, a file without a row isn't. */
export async function deleteFootage(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data: video } = await supabase.from("video_assets").select("title, storage_path").eq("id", id).eq("agency_id", agency.id).maybeSingle();
  if (!video) return RELOAD;
  const { error: fileError } = await supabase.storage.from(FOOTAGE_BUCKET).remove([video.storage_path]);
  if (fileError) return { ok: false, message: "The file couldn't be deleted. Try again." };
  const { error } = await supabase.from("video_assets").delete().eq("id", id).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "The file is deleted, but it's still listed. Delete it again.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "footage.deleted", targetType: "video", targetId: id, details: { title: video.title } });
  refresh(slug);
  return { ok: true, message: "Deleted. Scenarios that used it need another video." };
}

export async function playFootage(slug: string, id: string): Promise<PlayableVideo> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  return isUuid(id) ? footageLink({ agencyId: agency.id, userId: user.id, purpose: "library" }, id) : { missing: true };
}
