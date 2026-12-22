"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowUpIcon, BookOpenIcon, Loader2Icon, MessageSquarePlusIcon, RotateCcwIcon, SearchIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TUTOR_MAX_QUESTION_CHARS } from "@/lib/tutor/limits";
import { collectSources, messageText } from "@/lib/tutor/refs";
import type { ActionState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useDeleteLater } from "@/components/ui/undo";
import { TutorAnswer } from "./tutor-answer";

export type TutorThread = { id: string; title: string };

type Props = {
  slug: string;
  /** The saved conversation being shown, or undefined for a new one. */
  threadId?: string;
  initialMessages: UIMessage[];
  threads: TutorThread[];
  /** Example questions for a new conversation. */
  starters: string[];
  /** A question to ask straight away, from the Law page. */
  question?: string;
  remove: (threadId: string) => Promise<ActionState>;
};

const newId = () => crypto.randomUUID();

type ToolPart = { type: string; state?: string; input?: { query?: string }; output?: { sources?: unknown[] } };

/** "Searched the law for …: 6 passages", one line per lookup. */
function Lookup({ part }: { part: ToolPart }) {
  const done = part.state === "output-available" || part.state === "output-error";
  const found = part.output?.sources?.length ?? 0;
  const Icon = !done ? Loader2Icon : part.type === "tool-read_source" ? BookOpenIcon : SearchIcon;
  const what =
    part.type === "tool-read_source"
      ? done
        ? "Read a source in full"
        : "Reading a source"
      : `${done ? "Searched" : "Searching"} ${part.type === "tool-search_policy" ? "your agency's documents" : "the law"}${part.input?.query ? ` for “${part.input.query}”` : ""}`;
  return (
    <li className="flex items-center gap-1.5">
      <Icon className={cn("size-3.5 shrink-0", !done && "animate-spin")} aria-hidden />
      <span>
        {what}
        {done && part.type !== "tool-read_source" && (part.state === "output-error" ? ": didn't work" : `: ${found === 0 ? "nothing found" : `${found} passage${found === 1 ? "" : "s"}`}`)}
      </span>
    </li>
  );
}

export function TutorChat({ slug, threadId: savedId, initialMessages, threads, starters, remove, question }: Props) {
  // A new conversation gets its id here, not from the server, so a cached page never reuses one.
  const [threadId] = useState(() => savedId ?? newId());
  const [input, setInput] = useState("");
  const [deleting, startDeleting] = useTransition();
  const [hidden, setHidden] = useState<string[]>([]);
  const deleteLater = useDeleteLater();
  const bottomRef = useRef<HTMLDivElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<UIMessage>({
        api: `/a/${slug}/tutor/chat`,
        // The server keeps the conversation, so only the new question is sent.
        prepareSendMessagesRequest: ({ id, messages }) => {
          const last = messages.findLast((m) => m.role === "user");
          return { body: { threadId: id, messageId: last?.id, text: last ? messageText(last) : "" } };
        },
      }),
    [slug],
  );
  const { messages, sendMessage, status, error, regenerate, clearError } = useChat({ id: threadId, messages: initialMessages, transport, generateId: newId });
  const sources = useMemo(() => collectSources(messages), [messages]);
  const busy = status === "submitted" || status === "streaming";

  const started = messages.length > 0;
  const firstQuestion = messages.find((m) => m.role === "user");
  const listed = started && !threads.some((t) => t.id === threadId) ? [{ id: threadId, title: firstQuestion ? messageText(firstQuestion).slice(0, 80) : "New conversation" }, ...threads] : threads;

  // Once a conversation has started, give it its own address so a reload comes back to it.
  useEffect(() => {
    const path = `/a/${slug}/tutor/${threadId}`;
    if (started && window.location.pathname !== path) window.history.replaceState(null, "", path);
  }, [started, slug, threadId]);

  const ask = (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    clearError();
    setInput("");
    void sendMessage({ text: question });
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
  };

  // A question typed on the Law page is asked once, as soon as the page is here.
  const asked = useRef(false);
  useEffect(() => {
    if (!question || asked.current || initialMessages.length) return;
    asked.current = true;
    void sendMessage({ text: question.trim() });
  }, [question, initialMessages.length, sendMessage]);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
        {/* A full page load: a conversation started on this page only had its address swapped, so
            Next.js would treat a client-side link here as staying put and keep showing it. */}
        <a href={`/a/${slug}/tutor`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-full justify-start")}>
          <MessageSquarePlusIcon aria-hidden />
          New conversation
        </a>
        {listed.length > 0 && (
          <nav aria-label="Your conversations">
            <ul className="max-h-40 space-y-0.5 overflow-y-auto lg:max-h-[60dvh]">
              {listed.filter((t) => !hidden.includes(t.id)).map((t) => (
                <li key={t.id} className="group flex items-center">
                  <Link
                    href={`/a/${slug}/tutor/${t.id}`}
                    aria-current={t.id === threadId ? "page" : undefined}
                    className={cn("min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted", t.id === threadId && "bg-muted font-medium text-foreground")}
                  >
                    {t.title}
                  </Link>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete conversation: ${t.title}`}
                    disabled={deleting || (t.id === threadId && busy)}
                    className="lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
                    onClick={() =>
                      deleteLater(t.id, {
                        message: "Conversation deleted.",
                        hide: () => setHidden((h) => [...h, t.id]),
                        restore: () => setHidden((h) => h.filter((id) => id !== t.id)),
                        commit: () =>
                          startDeleting(async () => {
                            const result = await remove(t.id);
                            if (!result.ok) {
                              toast.error(result.message ?? "That didn't work.");
                              setHidden((h) => h.filter((id) => id !== t.id));
                            }
                            // A full page load, for the same reason as "New conversation" above.
                            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                            else if (t.id === threadId) window.location.assign(`/a/${slug}/tutor`);
                          }),
                      })
                    }
                  >
                    <Trash2Icon aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <p className="text-xs text-muted-foreground">Only you can see your conversations.</p>
      </aside>

      <div className="flex min-h-[65dvh] min-w-0 flex-col">
        <div className="flex-1 space-y-6 pb-6">
          {!started && (
            <div className="space-y-4 py-6">
              <p className="text-sm text-muted-foreground">
                Ask about a statute, a case, your agency&apos;s policy or how to write something up. The tutor looks it up in your agency&apos;s library and shows you the passages it used.
              </p>
              <ul className="grid gap-2 sm:grid-cols-2">
                {starters.map((s) => (
                  <li key={s}>
                    <button type="button" onClick={() => ask(s)} className="h-full w-full rounded-xl border bg-card p-3 text-left text-sm transition-colors hover:border-primary/40 hover:bg-muted/40">
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {messages.map((m, i) => {
            const text = messageText(m);
            if (m.role === "user") {
              return (
                <div key={m.id} className="ml-auto w-fit max-w-[85%] rounded-2xl bg-muted px-4 py-2 text-sm whitespace-pre-line">
                  <span className="sr-only">You asked: </span>
                  {text}
                </div>
              );
            }
            const streaming = busy && i === messages.length - 1;
            const lookups = (m.parts as ToolPart[]).filter((p) => p.type.startsWith("tool-"));
            return (
              <article key={m.id} aria-label="Tutor's answer" className="space-y-3">
                {lookups.length > 0 && (
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {lookups.map((p, n) => (
                      <Lookup key={n} part={p} />
                    ))}
                  </ul>
                )}
                {text && <TutorAnswer slug={slug} text={text} sources={sources} streaming={streaming} />}
              </article>
            );
          })}
          {busy && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2Icon className="size-4 animate-spin" aria-hidden />
              {status === "submitted" ? "Looking it up…" : "Answering…"}
            </p>
          )}
          {error && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <span className="flex-1">{error.message || "The tutor couldn't answer. Try again."}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void regenerate()}>
                <RotateCcwIcon aria-hidden />
                Try again
              </Button>
            </div>
          )}
          <div ref={bottomRef} className="scroll-mb-40" />
        </div>

        <form
          className="sticky bottom-0 space-y-2 border-t bg-background pt-3 pb-4"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <div className="flex items-end gap-2">
            <Label htmlFor="question" className="sr-only">
              Your question
            </Label>
            <Textarea
              id="question"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              rows={1}
              maxLength={TUTOR_MAX_QUESTION_CHARS}
              placeholder="Ask a question…"
              className="max-h-48 min-h-10"
            />
            <Button type="submit" size="icon" disabled={busy || !input.trim()} aria-label="Ask">
              <ArrowUpIcon aria-hidden />
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Training aid, not legal advice. These answers are automated and can be wrong, so check the sources, and confirm with your legal advisor or prosecutor.</p>
        </form>
      </div>
    </div>
  );
}
