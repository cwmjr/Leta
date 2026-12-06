"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckIcon, CopyIcon, ExternalLinkIcon, LinkIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { FormMessage } from "@/components/forms/form-message";
import { LocalDate } from "@/components/shell/local-date";
import { lastDay, linkState, type ShareLinkRow, type ShareLinkState } from "@/lib/share/types";
import type { ActionState } from "@/lib/types";

const STATE: Record<ShareLinkState, { label: string; variant: "default" | "secondary" | "outline" }> = {
  on: { label: "On", variant: "default" },
  unpublished: { label: "Not published", variant: "secondary" },
  expired: { label: "Expired", variant: "outline" },
  off: { label: "Off", variant: "outline" },
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function CopyButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          window.prompt("Copy this link", url);
        }
      }}
    >
      {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
    </Button>
  );
}

type ListProps = {
  links: ShareLinkRow[];
  siteUrl: string;
  revoke: (id: string) => Promise<ActionState>;
  /** The demo agency's address, to link each row to what it shares. Left out where that's already clear. */
  demoSlug?: string;
};

/** Public links with what visitors have done with each. */
export function ShareLinkList({ links, siteUrl, revoke, demoSlug }: ListProps) {
  return (
    <ul className="divide-y rounded-xl border">
      {links.map((l) => {
        const state = linkState(l);
        const url = `${siteUrl}/share/${l.token}`;
        return (
          <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <div className="min-w-60 flex-1 space-y-1">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {demoSlug ? (
                  <Link href={`/a/${demoSlug}/studio/${l.target}s/${l.module_id ?? l.lesson_id}`} className="hover:underline">
                    {l.title ?? "Deleted"}
                  </Link>
                ) : (
                  l.label || "Public link"
                )}
                <Badge variant={STATE[state].variant}>{STATE[state].label}</Badge>
                {l.practice_ai_enabled && <Badge variant="secondary">AI feedback</Badge>}
              </p>
              <p className="text-xs text-muted-foreground">
                {demoSlug && (
                  <>
                    {l.target === "module" ? "Module" : "Lesson"}
                    {l.label && ` · ${l.label}`} ·{" "}
                  </>
                )}
                made <LocalDate value={l.created_at} />
                {l.expires_at && state !== "off" && ` · ${state === "expired" ? "worked" : "works"} through ${lastDay(l.expires_at)}`}
              </p>
              <p className="text-xs text-muted-foreground">
                {l.last_used_at ? (
                  <>
                    {[
                      count(Number(l.visitors), "visitor"),
                      count(Number(l.views), "page view"),
                      count(Number(l.exercises), "exercise"),
                      count(Number(l.completions), "lesson") + " finished",
                      l.practice_ai_enabled && count(Number(l.ai_uses), "AI reply", "AI replies"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}{" "}
                    · last used <LocalDate value={l.last_used_at} />
                  </>
                ) : (
                  "Nobody has opened it yet."
                )}
              </p>
            </div>
            {state === "on" && (
              <>
                <CopyButton url={url} />
                <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  <ExternalLinkIcon aria-hidden />
                  Open
                </a>
              </>
            )}
            {state !== "off" && (
              <ConfirmActionButton label="Turn off this link" action={revoke.bind(null, l.id)} confirm="Turn Off This Link? It stops working right away for everyone who has it, and can't be turned back on.">
                Turn off
              </ConfirmActionButton>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type FormProps = { create: (options: { label: string; expiresOn: string; practiceAi: boolean; aiDailyLimit: number }) => Promise<ActionState>; what: "module" | "lesson"; published: boolean };

export function NewShareLinkForm({ create, what, published }: FormProps) {
  const [label, setLabel] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [practiceAi, setPracticeAi] = useState(false);
  const [limit, setLimit] = useState(5);
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  if (!published) return <p className="text-sm text-muted-foreground">Publish {what === "module" ? "this module and at least one of its lessons" : "this lesson and its module"} before sharing it.</p>;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await create({ label, expiresOn, practiceAi, aiDailyLimit: limit });
          if (!result.ok) return setState(result);
          setState({ ok: false });
          setLabel("");
          toast.success(result.message);
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
        <div className="space-y-1.5">
          <Label htmlFor="share-label">Who it&apos;s for (optional)</Label>
          <Input id="share-label" value={label} maxLength={120} placeholder="Chiefs' conference, spring" onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="share-ends">Ends on (optional)</Label>
          <Input id="share-ends" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-primary" checked={practiceAi} onChange={(e) => setPracticeAi(e.target.checked)} />
          AI feedback on writing
        </label>
        {practiceAi && (
          <label className="flex items-center gap-2">
            up to
            <Input type="number" min={1} max={25} value={limit} className="h-7 w-16" onChange={(e) => setLimit(Number(e.target.value))} />a day for each visitor
          </label>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Anyone with the link can open {what === "module" ? "every published lesson in this module" : "this lesson"} without signing in. {practiceAi && "AI feedback costs about a cent each time, from the demo agency's AI budget. "}
        Later changes you publish show up at the same link.
      </p>
      <FormMessage state={state} />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <LinkIcon aria-hidden />}
        Make a public link
      </Button>
    </form>
  );
}
