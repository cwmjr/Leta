"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { CheckIcon, DownloadCloudIcon, Loader2Icon, PencilIcon, SparklesIcon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { aboutCost } from "@/lib/ai/models";
import {
  briefCase,
  importCase,
  readCase,
  recordCase,
  saveCaseBrief,
  setCaseTreatment,
  updateCaseDetails,
  type CaseDetails,
  type ImportState,
} from "@/lib/law/actions";
import { estimateCaseBriefCost, lawQuoteFinder } from "@/lib/law/analysis";
import { caseFilePath, lawPaths } from "@/lib/law/paths";
import { TREATMENT_LABELS, type CaseLaw, type CaseTreatment } from "@/lib/law/types";
import type { ActionState } from "@/lib/types";
import { FileOrText, readFileOrText, uploadLibraryFile } from "./file-or-text";
import { JurisdictionSelect } from "./law-source-forms";
import { QuotedListEditor, newQuotedItem, type QuotedItem } from "./quoted-list-editor";

type Defaults = Partial<Pick<CaseLaw, "name" | "citation" | "court" | "jurisdiction" | "decided_on">>;

const readDetails = (form: FormData): CaseDetails => ({
  name: String(form.get("name") ?? ""),
  citation: String(form.get("citation") ?? ""),
  court: String(form.get("court") ?? ""),
  jurisdiction: String(form.get("jurisdiction")),
  decidedOn: String(form.get("decidedOn") ?? "") || null,
});

function CaseDetailFields({ idPrefix, defaults, state, disabled }: { idPrefix: string; defaults: Defaults; state: ActionState; disabled: boolean }) {
  const [jurisdiction, setJurisdiction] = useState(defaults.jurisdiction ?? "US");
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={id("name")}>Case name</Label>
          <Input id={id("name")} name="name" defaultValue={defaults.name} placeholder="Terry v. Ohio" required disabled={disabled} />
          <FieldError state={state} name="name" />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("citation")}>Citation</Label>
          <Input id={id("citation")} name="citation" defaultValue={defaults.citation} placeholder="392 U.S. 1" disabled={disabled} />
          <FieldError state={state} name="citation" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor={id("court")}>Court</Label>
          <Input id={id("court")} name="court" defaultValue={defaults.court} placeholder="U.S. Supreme Court" disabled={disabled} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("jurisdiction")}>Applies in</Label>
          <JurisdictionSelect id={id("jurisdiction")} value={jurisdiction} onChange={setJurisdiction} offer="all" disabled={disabled} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("decided")}>Decided</Label>
          <Input id={id("decided")} name="decidedOn" type="date" defaultValue={defaults.decided_on ?? undefined} disabled={disabled} />
        </div>
      </div>
    </>
  );
}

/** Adds a case from CourtListener by citation, or from an uploaded or pasted opinion. */
export function AddCaseForm({ slug, agencyId, jurisdiction, courtListener }: { slug: string | null; agencyId: string | null; jurisdiction: string; courtListener: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [method, setMethod] = useState<"import" | "upload">(courtListener ? "import" : "upload");
  const [step, setStep] = useState<"add" | "read">("add");
  const [state, setState] = useState<ImportState>({ ok: false });
  const [importCitation, setImportCitation] = useState("");
  const [importJurisdiction, setImportJurisdiction] = useState("US");

  async function finish(id: string, message?: string) {
    if (message) toast.success(message);
    setStep("read");
    const read = await readCase(slug, id);
    if (!read.ok) toast.error(read.message ?? "The opinion couldn't be read.");
    router.push(lawPaths(slug).case(id));
  }

  const runImport = (clusterId?: number) => {
    setState({ ok: false });
    setStep("add");
    startTransition(async () => {
      const result = await importCase(slug, { citation: importCitation, jurisdiction: importJurisdiction, clusterId });
      if (result.ok && result.caseId) await finish(result.caseId, result.message);
      else setState(result);
    });
  };

  const runUpload = (form: FormData) => {
    const file = readFileOrText(form);
    if (typeof file === "string") return setState({ ok: false, message: file });
    setState({ ok: false });
    setStep("add");
    startTransition(async () => {
      const id = crypto.randomUUID();
      const uploadId = crypto.randomUUID();
      const upload = await uploadLibraryFile(caseFilePath(agencyId, id, uploadId, file.name), uploadId, file);
      if ("error" in upload) return setState({ ok: false, message: upload.error });
      const recorded = await recordCase(slug, id, readDetails(form), upload.input);
      if (!recorded.ok) return setState(recorded);
      await finish(id, recorded.message);
    });
  };

  const buttonText = pending ? (step === "read" ? "Reading the opinion…" : method === "import" ? "Looking it up…" : "Uploading…") : null;

  return (
    <form
      className="space-y-4 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (method === "import") runImport();
        else runUpload(new FormData(e.currentTarget));
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-medium">Add a case</h2>
        {courtListener && (
          <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label="Where the opinion comes from">
            {(
              [
                ["import", "Import by citation"],
                ["upload", "Upload or paste"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="method"
                  checked={method === value}
                  onChange={() => {
                    setMethod(value);
                    setState({ ok: false });
                  }}
                  disabled={pending}
                  className="size-4 accent-primary"
                />
                {label}
              </label>
            ))}
          </div>
        )}
      </div>

      {method === "import" ? (
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <div className="space-y-2">
            <Label htmlFor="import-citation">Citation</Label>
            <Input id="import-citation" value={importCitation} onChange={(e) => setImportCitation(e.target.value)} placeholder="392 U.S. 1" required disabled={pending} />
            <p className="text-xs text-muted-foreground">Elassan sends only the citation to CourtListener, a free public database, and copies the opinion into your library.</p>
            <FieldError state={state} name="citation" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="import-jurisdiction">Applies in</Label>
            <JurisdictionSelect id="import-jurisdiction" value={importJurisdiction} onChange={setImportJurisdiction} offer="all" disabled={pending} />
          </div>
        </div>
      ) : (
        <>
          <CaseDetailFields idPrefix="case" defaults={{ jurisdiction }} state={state} disabled={pending} />
          <FileOrText id="case" fileLabel="Opinion file" textLabel="Opinion text" placeholder="Paste the court's opinion…" disabled={pending} />
        </>
      )}

      <FormMessage state={state} />
      {state.matches && (
        <ul className="divide-y rounded-lg border text-sm">
          {state.matches.map((m) => (
            <li key={m.clusterId} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1">
                {m.name}
                {m.decidedOn && <span className="text-muted-foreground"> · {m.decidedOn.slice(0, 4)}</span>}
              </span>
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => runImport(m.clusterId)}>
                Import this one
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : method === "import" ? <DownloadCloudIcon aria-hidden /> : <UploadIcon aria-hidden />}
        {buttonText ?? (method === "import" ? "Import case" : "Add case")}
      </Button>
    </form>
  );
}

export function EditCaseDialog({ slug, caseLaw }: { slug: string | null; caseLaw: CaseLaw }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<ActionState>({ ok: false });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PencilIcon aria-hidden />
        Edit details
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit case details</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const details = readDetails(new FormData(e.currentTarget));
            startTransition(async () => {
              const result = await updateCaseDetails(slug, caseLaw.id, details);
              setState(result.ok ? { ok: false } : result);
              if (result.ok) {
                toast.success(result.message ?? "Saved.");
                setOpen(false);
              }
            });
          }}
        >
          <CaseDetailFields idPrefix="edit-case" defaults={caseLaw} state={state} disabled={pending} />
          <FormMessage state={state} />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" aria-hidden />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Whether the case is still good law. A person checks this; AI never sets it. */
export function TreatmentForm({ slug, caseLaw }: { slug: string | null; caseLaw: CaseLaw }) {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<ActionState>({ ok: false });
  const [treatment, setTreatment] = useState<CaseTreatment>(caseLaw.treatment);
  return (
    <form
      className="space-y-4 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        startTransition(async () => {
          const result = await setCaseTreatment(slug, caseLaw.id, {
            treatment,
            note: String(form.get("note") ?? ""),
            checkedOn: String(form.get("checkedOn") ?? "") || null,
          });
          setState(result.ok ? { ok: false } : result);
          if (result.ok) toast.success(result.message ?? "Saved.");
        });
      }}
    >
      <div className="space-y-1">
        <h2 className="font-medium">Is it still good law?</h2>
        <p className="text-sm text-muted-foreground">Check a citator such as Shepard&apos;s or KeyCite, or ask your prosecutor. AI can&apos;t tell from the opinion, so it never sets this.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="treatment">Treatment</Label>
          <NativeSelect id="treatment" value={treatment} onChange={(e) => setTreatment(e.target.value as CaseTreatment)} disabled={pending}>
            {(Object.keys(TREATMENT_LABELS) as CaseTreatment[]).map((t) => (
              <option key={t} value={t}>
                {TREATMENT_LABELS[t]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor="checked-on">Checked on</Label>
          <Input id="checked-on" name="checkedOn" type="date" defaultValue={caseLaw.treatment_checked_on ?? undefined} disabled={pending} />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="treatment-note">Note{treatment === "limited" || treatment === "overruled" ? "" : " (optional)"}</Label>
        <Textarea id="treatment-note" name="note" defaultValue={caseLaw.treatment_note} rows={2} placeholder="Limited by … as to vehicle searches" disabled={pending} />
        <FieldError state={state} name="note" />
      </div>
      <FormMessage state={state} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" aria-hidden />}
        Save treatment
      </Button>
    </form>
  );
}

/** The case's summary, holding, rules and topics: drafted by AI or typed, then verified by a person. */
export function CaseBriefEditor({ slug, caseLaw, opinion, aiReady }: { slug: string | null; caseLaw: CaseLaw; opinion: string; aiReady: boolean }) {
  const confirmIt = useConfirm();
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState<"ai" | "draft" | "verify" | null>(null);
  const [state, setState] = useState<ActionState>({ ok: false });
  const [summary, setSummary] = useState(caseLaw.summary);
  const [holding, setHolding] = useState(caseLaw.holding);
  const [topics, setTopics] = useState(caseLaw.topics.join(", "));
  const [rules, setRules] = useState<QuotedItem[]>(() => caseLaw.rules.map((r) => newQuotedItem({ key: r.id, text: r.text, quote: r.quote })));

  const found = useMemo(() => lawQuoteFinder(opinion), [opinion]);

  const save = (verified: boolean) => {
    setDoing(verified ? "verify" : "draft");
    startTransition(async () => {
      const result = await saveCaseBrief(slug, caseLaw.id, {
        summary,
        holding,
        topics: topics.split(","),
        rules: rules.map(({ text, quote }) => ({ text, quote })),
        verified,
      });
      setState(result.ok ? { ok: false } : result);
      if (result.ok) toast.success(result.message ?? "Saved.");
    });
  };

  const hasContent = Boolean(summary || holding || rules.length);
  const unfound = rules.filter((r) => r.quote.trim() && !found(r.quote)).length;

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4" aria-labelledby="brief-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id="brief-title" className="font-medium">
            Brief
          </h2>
          <p className="max-w-2xl text-sm text-muted-foreground">What trainees learn from this case. They see it once you verify it, along with the full opinion.</p>
        </div>
        {aiReady && opinion && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={async () => {
              if (hasContent && !(await confirmIt({ title: "Replace this brief with a new AI draft?", body: "It will need verifying again.", confirm: "Replace the brief" }))) return;
              setDoing("ai");
              startTransition(async () => {
                const result = await briefCase(slug, caseLaw.id);
                setState(result.ok ? { ok: false } : result);
                if (result.ok) toast.success(result.message ?? "Drafted.");
              });
            }}
          >
            {pending && doing === "ai" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            {pending && doing === "ai" ? "Reading the opinion…" : `Draft with AI${aboutCost(estimateCaseBriefCost(opinion.length))}`}
          </Button>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="holding">Holding</Label>
        <Textarea id="holding" value={holding} onChange={(e) => setHolding(e.target.value)} rows={2} placeholder="The rule this decision stands for" disabled={pending} />
        <FieldError state={state} name="holding" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="summary">Summary</Label>
        <Textarea id="summary" value={summary} onChange={(e) => setSummary(e.target.value)} rows={4} placeholder="What happened and how the court ruled" disabled={pending} />
      </div>
      <QuotedListEditor
        legend="What an officer must do or show"
        hint="Each part of the court's test, with the words of the opinion it comes from."
        noun="rule"
        textLabel="In plain words"
        items={rules}
        onChange={setRules}
        quoteFound={found}
        disabled={pending}
      />
      <div className="space-y-2">
        <Label htmlFor="topics">Topics</Label>
        <Input id="topics" value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="Investigative stops, Frisk" disabled={pending} />
        <p className="text-xs text-muted-foreground">Separate topics with commas.</p>
      </div>
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={pending || !hasContent} onClick={() => save(true)}>
          {pending && doing === "verify" ? <Loader2Icon className="animate-spin" aria-hidden /> : <CheckIcon aria-hidden />}
          Save and verify
        </Button>
        <Button type="button" variant="outline" disabled={pending || !hasContent} onClick={() => save(false)}>
          {pending && doing === "draft" && <Loader2Icon className="animate-spin" aria-hidden />}
          Save as draft
        </Button>
        {unfound > 0 && (
          <p className="text-xs text-destructive">
            {unfound} quote{unfound === 1 ? " isn't" : "s aren't"} in the opinion.
          </p>
        )}
      </div>
    </section>
  );
}
