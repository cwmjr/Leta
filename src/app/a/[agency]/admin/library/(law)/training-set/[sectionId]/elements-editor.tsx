"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useMemo, useState, useTransition } from "react";
import { CheckIcon, CopyIcon, Loader2Icon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import { QuotedListEditor, newQuotedItem, type QuotedItem } from "@/components/law/quoted-list-editor";
import { aboutCost } from "@/lib/ai/models";
import { estimateElementsCost, lawQuoteFinder } from "@/lib/law/analysis";
import type { LawDegree, LawElement } from "@/lib/law/types";
import type { ActionState } from "@/lib/types";
import type { ElementsInput } from "../actions";

type Props = {
  body: string;
  elements: LawElement[];
  degrees: LawDegree[];
  note: string;
  /** AI or another agency's draft has filled this in, even if with nothing. */
  drafted: boolean;
  verified: boolean;
  aiReady: boolean;
  sharedAvailable: boolean;
  save: (input: ElementsInput) => Promise<ActionState>;
  draft: () => Promise<ActionState>;
  copyShared: () => Promise<ActionState>;
};

export function ElementsEditor(props: Props) {
  const confirmIt = useConfirm();
  const [elements, setElements] = useState<QuotedItem[]>(() => props.elements.map((e) => newQuotedItem({ key: e.id, text: e.text, quote: e.quote })));
  const [degrees, setDegrees] = useState<QuotedItem[]>(() => props.degrees.map((d) => newQuotedItem({ key: d.id, title: d.degree, text: d.when, quote: d.quote })));
  const [note, setNote] = useState(props.note);
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState<"ai" | "copy" | "draft" | "verify" | null>(null);

  const found = useMemo(() => lawQuoteFinder(props.body), [props.body]);

  const hasContent = elements.length + degrees.length > 0;
  const run = (which: typeof doing, action: () => Promise<ActionState>) => {
    setDoing(which);
    startTransition(async () => {
      const result = await action();
      setState(result.ok ? { ok: false } : result);
      if (result.ok) toast.success(result.message ?? "Saved.");
    });
  };
  const replace = async (which: "ai" | "copy", action: () => Promise<ActionState>) => {
    if (hasContent && !(await confirmIt({ title: "Replace these elements with a new draft?", body: "It will need verifying again.", confirm: "Replace them" }))) return;
    run(which, action);
  };
  const save = (verified: boolean) =>
    run(verified ? "verify" : "draft", () =>
      props.save({
        elements: elements.map(({ text, quote }) => ({ text, quote })),
        degrees: degrees.map(({ title, text, quote }) => ({ degree: title ?? "", when: text, quote })),
        note,
        verified,
      }),
    );
  const busy = (which: typeof doing) => pending && doing === which;

  return (
    <div className="space-y-6">
      {(props.aiReady || props.sharedAvailable) && (
        <div className="flex flex-wrap gap-2">
          {props.aiReady && (
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => replace("ai", props.draft)}>
              {busy("ai") ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
              {busy("ai") ? "Reading the section…" : `Draft with AI${aboutCost(estimateElementsCost([props.body.length]))}`}
            </Button>
          )}
          {props.sharedAvailable && (
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => replace("copy", props.copyShared)}>
              {busy("copy") ? <Loader2Icon className="animate-spin" aria-hidden /> : <CopyIcon aria-hidden />}
              Start from elements another agency verified
            </Button>
          )}
        </div>
      )}
      {!hasContent && !props.verified && (
        <p className="text-sm text-muted-foreground">
          {props.drafted ? "AI found nothing to break down here. " : ""}If this section only defines terms or sets penalties for another section, mark it as needing no elements.
        </p>
      )}
      <QuotedListEditor
        legend="Elements"
        hint="Each thing an officer must be able to show, with the words of the statute it comes from. Trainees cite these in their reports."
        noun="element"
        textLabel="In plain words"
        items={elements}
        onChange={setElements}
        quoteFound={found}
        disabled={pending}
      />
      <QuotedListEditor
        legend="Degrees"
        hint="Each classification this section sets and what triggers it. Leave empty if the penalty is in another section."
        noun="degree"
        titleLabel="Degree, e.g. Class A misdemeanor"
        textLabel="When it applies"
        items={degrees}
        onChange={setDegrees}
        quoteFound={found}
        disabled={pending}
      />
      <div className="space-y-2">
        <Label htmlFor="note">Agency note (optional)</Label>
        <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="How your prosecutor charges this, or what trainees often miss" disabled={pending} />
        <p className="text-xs text-muted-foreground">Trainees see this with the elements.</p>
      </div>
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant={hasContent ? "default" : "outline"} disabled={pending} onClick={() => save(true)}>
          {busy("verify") ? <Loader2Icon className="animate-spin" aria-hidden /> : <CheckIcon aria-hidden />}
          {hasContent ? "Save and verify" : "Verify: no elements needed"}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => save(false)}>
          {busy("draft") && <Loader2Icon className="animate-spin" aria-hidden />}
          {props.verified ? "Save and unverify" : "Save as draft"}
        </Button>
      </div>
    </div>
  );
}
