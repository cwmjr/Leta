"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2Icon, PencilIcon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { readLawSource, recordLawSource, replaceLawFile, updateLawSource, type LawSourceDetails } from "@/lib/law/actions";
import { lawFilePath } from "@/lib/law/paths";
import { JURISDICTIONS, LAW_LEVEL_LABELS, type LawLevel, type LawSource } from "@/lib/law/types";
import type { ActionState } from "@/lib/types";
import { FileOrText, readFileOrText, uploadLibraryFile } from "./file-or-text";

type JurisdictionSelectProps = {
  id: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  /** Which choices to offer: federal only, states only, or both. */
  offer: "federal" | "states" | "all";
};

export function JurisdictionSelect({ id, value, onChange, disabled, offer }: JurisdictionSelectProps) {
  return (
    <NativeSelect id={id} name="jurisdiction" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      {value === "" && <option value="">Choose a state</option>}
      {Object.entries(JURISDICTIONS)
        .filter(([code]) => offer === "all" || (code === "US") === (offer === "federal"))
        .map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
    </NativeSelect>
  );
}

const readDetails = (form: FormData): LawSourceDetails => ({
  title: String(form.get("title") ?? ""),
  level: String(form.get("level")) as LawLevel,
  jurisdiction: String(form.get("jurisdiction")),
  county: String(form.get("county") ?? ""),
  city: String(form.get("city") ?? ""),
  citationPrefix: String(form.get("citationPrefix") ?? ""),
  sectionExample: String(form.get("sectionExample") ?? ""),
  versionLabel: String(form.get("versionLabel") ?? ""),
  effectiveOn: String(form.get("effectiveOn") ?? "") || null,
});

type Defaults = Partial<Pick<LawSource, "title" | "level" | "jurisdiction" | "county" | "city" | "citation_prefix" | "section_example" | "version_label" | "effective_on">>;

function DetailFields({ idPrefix, defaults, state, disabled, withVersion }: { idPrefix: string; defaults: Defaults; state: ActionState; disabled: boolean; withVersion: boolean }) {
  const [level, setLevel] = useState<LawLevel>(defaults.level ?? "state");
  const [usState, setUsState] = useState(defaults.jurisdiction && defaults.jurisdiction !== "US" ? defaults.jurisdiction : "");
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={id("title")}>Title</Label>
        <Input id={id("title")} name="title" defaultValue={defaults.title} placeholder="Title 76, Criminal Code" required disabled={disabled} />
        <FieldError state={state} name="title" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={id("level")}>Level</Label>
          <NativeSelect
            id={id("level")}
            name="level"
            value={level}
            disabled={disabled}
            onChange={(e) => setLevel(e.target.value as LawLevel)}
          >
            {(Object.keys(LAW_LEVEL_LABELS) as LawLevel[]).map((l) => (
              <option key={l} value={l}>
                {LAW_LEVEL_LABELS[l]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("jurisdiction")}>State</Label>
          <JurisdictionSelect
            id={id("jurisdiction")}
            value={level === "federal" ? "US" : usState}
            onChange={setUsState}
            offer={level === "federal" ? "federal" : "states"}
            disabled={disabled}
          />
          <FieldError state={state} name="jurisdiction" />
        </div>
      </div>
      {(level === "county" || level === "municipal") && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={id("county")}>County or parish</Label>
            <Input id={id("county")} name="county" defaultValue={defaults.county} maxLength={80} disabled={disabled} />
            <FieldError state={state} name="county" />
          </div>
          {level === "municipal" && (
            <div className="space-y-2">
              <Label htmlFor={id("city")}>City or town</Label>
              <Input id={id("city")} name="city" defaultValue={defaults.city} maxLength={80} disabled={disabled} />
              <FieldError state={state} name="city" />
            </div>
          )}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={id("prefix")}>Citation starts with</Label>
          <Input id={id("prefix")} name="citationPrefix" defaultValue={defaults.citation_prefix} placeholder="Utah Code §" disabled={disabled} />
          <p className="text-xs text-muted-foreground">Goes in front of each section number, as in &ldquo;Utah Code § 76-5-102&rdquo;.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("example")}>Example section number (optional)</Label>
          <Input id={id("example")} name="sectionExample" defaultValue={defaults.section_example} placeholder="76-5-102" disabled={disabled} />
          <p className="text-xs text-muted-foreground">Copy one from the file if Elassan doesn&apos;t split its sections correctly.</p>
        </div>
      </div>
      {withVersion && <VersionFields idPrefix={idPrefix} defaults={defaults} disabled={disabled} />}
    </>
  );
}

function VersionFields({ idPrefix, defaults, disabled }: { idPrefix: string; defaults: Defaults; disabled: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-version`}>Version (optional)</Label>
        <Input id={`${idPrefix}-version`} name="versionLabel" defaultValue={defaults.version_label} placeholder="2026 General Session" disabled={disabled} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-effective`}>Current through (optional)</Label>
        <Input id={`${idPrefix}-effective`} name="effectiveOn" type="date" defaultValue={defaults.effective_on ?? undefined} disabled={disabled} />
      </div>
    </div>
  );
}

export function AddLawSourceForm({ slug, agencyId, defaults }: { slug: string | null; agencyId: string | null; defaults: Defaults }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<"upload" | "read">("upload");
  const [state, setState] = useState<ActionState>({ ok: false });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = readFileOrText(form);
    if (typeof file === "string") return setState({ ok: false, message: file });
    setState({ ok: false });
    setStep("upload");
    startTransition(async () => {
      const id = crypto.randomUUID();
      const uploadId = crypto.randomUUID();
      const upload = await uploadLibraryFile(lawFilePath(agencyId, id, uploadId, file.name), uploadId, file);
      if ("error" in upload) return setState({ ok: false, message: upload.error });
      const recorded = await recordLawSource(slug, id, readDetails(form), upload.input);
      if (!recorded.ok) return setState(recorded);
      formRef.current?.reset();
      setStep("read");
      const read = await readLawSource(slug, id);
      if (read.ok) toast.success(read.message ?? "Read the file.");
      else setState({ ok: false, message: `Uploaded, but Elassan couldn't read it: ${read.message ?? "try again from the list."}` });
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card p-4">
      <h2 className="font-medium">Add a Code or Ordinance</h2>
      <FileOrText id="law" fileLabel="File" textLabel="Text of the sections" placeholder={"76-5-102. Assault -- Penalties.\n(1) …"} disabled={pending} />
      <DetailFields idPrefix="law" defaults={defaults} state={state} disabled={pending} withVersion />
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <UploadIcon aria-hidden />}
        {pending ? (step === "read" ? "Reading the sections…" : "Uploading…") : "Add to the library"}
      </Button>
    </form>
  );
}

export function EditLawSourceDialog({ slug, source }: { slug: string | null; source: LawSource }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<ActionState>({ ok: false });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PencilIcon aria-hidden />
        Edit details
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit {source.title}</DialogTitle>
          <DialogDescription>Read the file again afterwards if you change the citation format or the example number.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const details = readDetails(new FormData(e.currentTarget));
            startTransition(async () => {
              const result = await updateLawSource(slug, source.id, details);
              setState(result.ok ? { ok: false } : result);
              if (result.ok) {
                toast.success(result.message ?? "Saved.");
                setOpen(false);
              }
            });
          }}
        >
          <DetailFields idPrefix="edit-law" defaults={source} state={state} disabled={pending} withVersion />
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

/** Uploads a newer file for the same code. Sections that are still in it keep their training. */
export function NewVersionDialog({ slug, agencyId, source }: { slug: string | null; agencyId: string | null; source: LawSource }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<ActionState>({ ok: false });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <UploadIcon aria-hidden />
        New version
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Upload a New Version of {source.title}</DialogTitle>
          <DialogDescription>
            Sections are matched by number, so training sets and verified elements carry over. When a section&apos;s text has changed, its elements are flagged
            for another look.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const file = readFileOrText(form);
            if (typeof file === "string") return setState({ ok: false, message: file });
            startTransition(async () => {
              setState({ ok: false });
              const uploadId = crypto.randomUUID();
              const upload = await uploadLibraryFile(lawFilePath(agencyId, source.id, uploadId, file.name), uploadId, file);
              if ("error" in upload) return setState({ ok: false, message: upload.error });
              const replaced = await replaceLawFile(slug, source.id, upload.input, {
                versionLabel: String(form.get("versionLabel") ?? ""),
                effectiveOn: String(form.get("effectiveOn") ?? "") || null,
              });
              if (!replaced.ok) return setState(replaced);
              const read = await readLawSource(slug, source.id);
              if (!read.ok) return setState({ ok: false, message: `Uploaded, but Elassan couldn't read it: ${read.message ?? "try again."}` });
              toast.success(read.message ?? "Read the new version.");
              setOpen(false);
            });
          }}
        >
          <FileOrText id="new-version" fileLabel="File" textLabel="Text of the sections" placeholder="Paste every section, not only the changed ones." disabled={pending} />
          <VersionFields idPrefix="new-version" defaults={{}} disabled={pending} />
          <FormMessage state={state} />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" aria-hidden />}
              {pending ? "Uploading and reading…" : "Upload and read"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
