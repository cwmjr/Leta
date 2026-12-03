import { after } from "next/server";
import { createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type ModelMessage, type UIMessage } from "ai";
import { z } from "zod";
import { AiBudgetError, aiErrorMessage, gatewayOptions, isAiConfigured } from "@/lib/ai/gateway";
import { MODELS, estimateCostUsd } from "@/lib/ai/models";
import { assertWithinBudget, recordUsage, reportedCost } from "@/lib/ai/usage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { TUTOR_DAILY_LIMIT, TUTOR_MAX_QUESTION_CHARS } from "@/lib/tutor/limits";
import { tutorInstructions } from "@/lib/tutor/prompt";
import { collectSources, messageText } from "@/lib/tutor/refs";
import { createTutorTools } from "@/lib/tutor/tools";

// Answers stream for as long as the model searches and writes.
export const maxDuration = 120;

const MAX_STEPS = 6;
/** Earlier messages the model sees. Their tool results are left out: it can search again. */
const HISTORY_MESSAGES = 20;
/** A question with a few searches, for the budget check. */
const ESTIMATE = { inputTokens: 30_000, outputTokens: 2_000 };

const bodySchema = z.object({
  threadId: z.uuid(),
  messageId: z.uuid(),
  text: z.string().trim().min(1).max(TUTOR_MAX_QUESTION_CHARS),
});

/** The chat shows this text to the member. */
const refuse = (status: number, message: string) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** Questions this member has asked in the past 24 hours. Counted from usage rows, which members can't delete. */
async function questionsToday(userId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from("ai_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("feature", "tutor")
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (error) throw new Error(`Couldn't count questions: ${error.message}`);
  return count ?? 0;
}

export async function POST(request: Request, ctx: RouteContext<"/a/[agency]/tutor/chat">) {
  const { agency: slug } = await ctx.params;
  const { agency, user } = await requireMembership(slug);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, `Questions can be up to ${TUTOR_MAX_QUESTION_CHARS.toLocaleString("en-US")} characters.`);
  const { threadId, messageId, text } = parsed.data;

  if (!isAiConfigured()) return refuse(503, "The tutor isn't connected yet. Ask your agency's admin.");
  try {
    await assertWithinBudget(agency, estimateCostUsd(MODELS.tutor, ESTIMATE));
  } catch (error) {
    if (error instanceof AiBudgetError) return refuse(402, "Your agency has used its AI budget for this month, so the tutor is paused. Ask your agency's admin.");
    throw error;
  }
  if ((await questionsToday(user.id)) >= TUTOR_DAILY_LIMIT) {
    return refuse(429, `You've reached the limit of ${TUTOR_DAILY_LIMIT} questions in 24 hours. Try again later.`);
  }

  // Everything below runs as the member: row-level security keeps conversations to their owner.
  const supabase = await createClient();
  const owner = { agency_id: agency.id, user_id: user.id };
  const { data: thread } = await supabase.from("tutor_threads").select("id").eq("id", threadId).eq("agency_id", agency.id).maybeSingle();
  if (!thread) {
    const title = text.replace(/\s+/g, " ").slice(0, 80);
    const { error } = await supabase.from("tutor_threads").insert({ id: threadId, ...owner, title });
    if (error) return refuse(404, "That conversation isn't available. Start a new one.");
  }

  const { data: rows, error: historyError } = await supabase
    .from("tutor_messages")
    .select("id, role, parts")
    .eq("thread_id", threadId)
    .neq("id", messageId)
    .order("seq", { ascending: false })
    .limit(HISTORY_MESSAGES);
  if (historyError) return refuse(500, "Couldn't load this conversation. Try again.");
  const history = ((rows ?? []) as Pick<UIMessage, "id" | "role" | "parts">[]).reverse();

  // Asking again after a failure sends the same message id, so it's only stored once.
  const { error: saveError } = await supabase
    .from("tutor_messages")
    .upsert({ id: messageId, thread_id: threadId, ...owner, role: "user", parts: [{ type: "text", text }] }, { onConflict: "id", ignoreDuplicates: true });
  if (saveError) return refuse(500, "Couldn't save your question. Try again.");

  const messages: ModelMessage[] = history.flatMap((m): ModelMessage[] => {
    const content = messageText(m);
    if (!content || m.role === "system") return [];
    return [{ role: m.role, content }];
  });
  messages.push({ role: "user", content: text });

  const result = streamText({
    model: MODELS.tutor,
    instructions: tutorInstructions(agency, [...collectSources(history).values()].slice(-40)),
    messages,
    tools: createTutorTools({ supabase, agency, userId: user.id }),
    stopWhen: isStepCount(MAX_STEPS),
    // The last step has to be an answer, not another search.
    prepareStep: ({ stepNumber }) => (stepNumber === MAX_STEPS - 1 ? { toolChoice: "none" } : {}),
    maxOutputTokens: 4_000,
    providerOptions: gatewayOptions({ userId: user.id, agencyId: agency.id, feature: "tutor" }),
    onEnd: async ({ steps }) => {
      const sum = (pick: (s: (typeof steps)[number]) => number | undefined) => steps.reduce((n, s) => n + (pick(s) ?? 0), 0);
      const costs = steps.map((s) => reportedCost(s.providerMetadata));
      await recordUsage({
        agencyId: agency.id,
        userId: user.id,
        feature: "tutor",
        model: MODELS.tutor,
        inputTokens: sum((s) => s.usage.inputTokens),
        outputTokens: sum((s) => s.usage.outputTokens),
        cacheReadTokens: sum((s) => s.usage.inputTokenDetails.cacheReadTokens),
        cacheWriteTokens: sum((s) => s.usage.inputTokenDetails.cacheWriteTokens),
        reportedCostUsd: costs.every((c) => c !== null) ? costs.reduce<number>((n, c) => n + (c ?? 0), 0) : null,
      });
    },
  });
  // Finish, record and save the answer even if the member closes the page.
  after(Promise.resolve(result.consumeStream()));

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: [...history, { id: messageId, role: "user", parts: [{ type: "text", text }] }] as UIMessage[],
      generateMessageId: () => crypto.randomUUID(),
      sendReasoning: false,
      onError: (error) => aiErrorMessage(error, "The tutor couldn't finish that answer. Try again."),
      onEnd: async ({ responseMessage }) => {
        if (!messageText(responseMessage)) return;
        const { error } = await supabase
          .from("tutor_messages")
          .insert({ id: responseMessage.id, thread_id: threadId, ...owner, role: "assistant", parts: responseMessage.parts });
        if (error) console.error("tutor_messages insert failed", error.message);
        await supabase.from("tutor_threads").update({ updated_at: new Date().toISOString() }).eq("id", threadId);
      },
    }),
  });
}
