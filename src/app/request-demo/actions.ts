"use server";

import { checkBotId } from "botid/server";
import { demoRequestSchema, saveDemoRequest } from "@/lib/demo-requests";
import { getShared } from "@/lib/share/content";
import type { ActionState } from "@/lib/types";

// Anyone on the internet can call this.

/** True for a person, as far as Vercel BotID can tell. When it can't be asked, the request is still kept. */
async function looksLikeBot(): Promise<boolean> {
  try {
    return (await checkBotId({ advancedOptions: { checkLevel: "basic" } })).isBot;
  } catch (error) {
    console.error("BotID check failed", error);
    return false;
  }
}

export async function requestDemo(_prev: ActionState, formData: FormData): Promise<ActionState> {
  // A field people never see. Bots that fill in every box fill this one in too; they're told it went through.
  if (String(formData.get("website") ?? "").trim()) return { ok: true };

  const parsed = demoRequestSchema.safeParse({
    name: formData.get("name") ?? "",
    email: String(formData.get("email") ?? "").trim(),
    phone: formData.get("phone") ?? "",
    agency: formData.get("agency") ?? "",
    title: formData.get("title") ?? "",
    state: formData.get("state") ?? "",
    officers: formData.get("officers") ?? "",
    message: formData.get("message") ?? "",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, fieldErrors };
  }

  // The page says where they came from. A public link's title is looked up here, never taken from the form.
  const source = formData.get("source") === "home" ? "home" : formData.get("source") === "share" ? "share" : "direct";
  const token = String(formData.get("link") ?? "");
  const shared = source === "share" && token ? await getShared(token).catch(() => null) : null;
  const sourceTitle = shared?.module?.title ?? shared?.lesson?.title ?? null;

  try {
    const saved = await saveDemoRequest(parsed.data, { source, sourceTitle, likelyBot: await looksLikeBot() });
    if (saved === "limit") return { ok: false, message: "We've had several requests from your network today. Email us instead, or try again tomorrow." };
  } catch (error) {
    console.error(error);
    return { ok: false, message: "That didn't go through. Try again in a minute." };
  }
  return { ok: true };
}
