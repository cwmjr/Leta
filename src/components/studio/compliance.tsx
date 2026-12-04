"use client";

import { useCallback, useState, useTransition } from "react";
import { CheckCircle2Icon, ChevronRightIcon, Loader2Icon, ScaleIcon, ShieldCheckIcon, TriangleAlertIcon, WrenchIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import { LocalDate } from "@/components/shell/local-date";
import { formatUsd } from "@/lib/ai/models";
import { CHECK_COST } from "@/lib/compliance/cost";
import { ASSISTIVE_NOTE, FINDING_KINDS, SEVERITIES, SEVERITY_LABELS, isBlocking, readable, type CheckReason, type CheckState, type Finding, type FindingStatus, type Severity } from "@/lib/compliance/types";
import type { ActionState } from "@/lib/types";
import type { PublishState } from "@/lib/compliance/gate";
import { cn } from "@/lib/utils";

export type ComplianceActions = {
  /** Missing when AI isn't connected. */
  check?: (reason: Exclude<CheckReason, "source_changed">) => Promise<ActionState & { state?: CheckState }>;
  decide: (findingId: string, status: FindingStatus, note: string) => Promise<ActionState>;
};

/** The check of what's being edited, and running it again. */
export function useCompliance(initial: CheckState, actions: ComplianceActions) {
  const [state, setState] = useState(initial);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(initial.lastError);
  const [fixed, setFixed] = useState<ReadonlySet<string>>(new Set());
  const { check } = actions;

  const run = useCallback(
    async (reason: Exclude<CheckReason, "source_changed">): Promise<CheckState | null> => {
      if (!check) return null;
      setChecking(true);
      setError(null);
      try {
        const result = await check(reason);
        if (!result.ok || !result.state) {
          setError(result.message ?? "The check didn't work this time. Try again.");
          return null;
        }
        setState(result.state);
        setFixed(new Set());
        return result.state;
      } catch {
        setError("The connection was lost during the check. Reload the page to see whether it finished.");
        return null;
      } finally {
        setChecking(false);
      }
    },
    [check],
  );
  const decide = async (finding: Finding, status: FindingStatus, note: string): Promise<ActionState> => {
    const result = await actions.decide(finding.id, status, note);
    if (result.ok) setState((now) => (now.check ? { ...now, check: { ...now.check, findings: now.check.findings.map((f) => (f.id === finding.id ? { ...f, status, note: status === "open" ? "" : note.trim(), resolved_by: null, resolved_at: null } : f)) } } : now));
    return result;
  };
  const markFixed = (id: string) => setFixed((now) => new Set(now).add(id));
  return { ...state, checking, error, run, decide, fixed, markFixed, canCheck: !!check };
}
export type Compliance = ReturnType<typeof useCompliance>;

/**
 * Publishing a draft: it's checked first unless it just was. When something serious is open, or the check doesn't
 * work, `why` says so, and publishing takes a reason.
 */
export function usePublish({ compliance, publish, onPublished, onError }: { compliance: Compliance; publish: (note: string) => Promise<PublishState>; onPublished: (message?: string) => void; onError: (state: ActionState) => void }) {
  const [why, setWhy] = useState<string | null>(null);
  const go = async (note = "") => {
    let result = await publish(note);
    if (!result.ok && result.needs === "check") {
      if (!(await compliance.run("publish"))) return setWhy("It couldn't be checked against your law and policy.");
      result = await publish(note);
    }
    if (result.ok) {
      setWhy(null);
      onPublished(result.message);
    } else if (result.needs === "reason") {
      const why = result.message ?? "Something serious is open.";
      setWhy(why);
      toast.error(why);
      document.getElementById("compliance")?.scrollIntoView({ block: "start", behavior: "smooth" });
    } else onError(result);
  };
  return { why, go, cancel: () => setWhy(null) };
}

/** Opens a card in an editor and brings it into view. */
export function showPart(partId: string, open: (id: string) => void) {
  open(partId);
  // Once it's been drawn.
  setTimeout(() => document.getElementById(`edit-${partId}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
}

const LOOK: Record<Severity, string> = {
  high: "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
  medium: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  low: "text-muted-foreground",
};

/** "2 serious, 1 minor" */
export function countFindings(findings: Pick<Finding, "severity" | "status">[]): string {
  const open = findings.filter((f) => f.status !== "dismissed");
  return SEVERITIES.flatMap((s) => {
    const n = open.filter((f) => f.severity === s).length;
    return n ? [`${n} ${SEVERITY_LABELS[s].toLowerCase()}`] : [];
  }).join(", ");
}

type ListProps = {
  compliance: Compliance;
  /** Who may publish decides about findings. */
  canDecide: boolean;
  /** Puts a finding's fix in the draft. False when its words aren't there any more. Missing when there's no draft. */
  onFix?: (finding: Finding) => boolean;
  /** Opens the block or task a finding is in. */
  onOpen?: (partId: string) => void;
  people: Record<string, string>;
};

function FindingCard({ finding: f, compliance, canDecide, onFix, onOpen, people }: ListProps & { finding: Finding }) {
  const [deciding, setDeciding] = useState<Exclude<FindingStatus, "open"> | null>(null);
  const [note, setNote] = useState("");
  const [state, setState] = useState<ActionState>({ ok: true });
  const [pending, startTransition] = useTransition();
  const fixed = compliance.fixed.has(f.id);
  const decide = (status: FindingStatus, why: string) =>
    startTransition(async () => {
      const result = await compliance.decide(f, status, why).catch((): ActionState => ({ ok: false, message: "The connection was lost. Try again." }));
      setState(result);
      if (result.ok) setDeciding(null);
    });
  return (
    <li className="space-y-2 rounded-lg border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className={LOOK[f.severity]}>
          {SEVERITY_LABELS[f.severity]}
        </Badge>
        <span className="font-medium">{FINDING_KINDS[f.kind]}</span>
        {f.part_label &&
          (onOpen ? (
            <button type="button" className="flex items-center rounded text-xs text-muted-foreground underline outline-none focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => onOpen(f.part_id)}>
              {f.part_label}
              <ChevronRightIcon className="size-3" aria-hidden />
            </button>
          ) : (
            <span className="text-xs text-muted-foreground">{f.part_label}</span>
          ))}
      </div>
      <p className="whitespace-pre-line">{f.problem}</p>
      {f.kind === "unverified_suggestion" && <p className="text-xs text-muted-foreground">Nothing in your library backs this up. Look it up before you act on it.</p>}
      {(f.quote || f.source_quote) && (
        <dl className="space-y-1.5">
          {f.quote && (
            <div>
              <dt className="text-xs text-muted-foreground">This says</dt>
              <dd className="border-l-2 pl-2">&ldquo;{readable(f.quote)}&rdquo;</dd>
            </div>
          )}
          {f.source_quote && (
            <div>
              <dt className="text-xs text-muted-foreground">{f.source_label} {f.kind === "internal_inconsistency" ? "also says" : "says"}</dt>
              <dd className="border-l-2 border-primary/50 pl-2">&ldquo;{f.source_quote}&rdquo;</dd>
            </div>
          )}
        </dl>
      )}
      {f.suggestion && (
        <p className="whitespace-pre-line">
          <span className="font-medium">Suggestion: </span>
          {f.suggestion}
        </p>
      )}
      {f.status !== "open" && (
        <p className="rounded-md bg-muted px-3 py-2">
          <span className="font-medium">{f.status === "dismissed" ? "Dismissed" : "For a legal advisor"}</span>
          {f.resolved_by && people[f.resolved_by] && ` by ${people[f.resolved_by]}`}: {f.note}
        </p>
      )}
      {fixed ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CheckCircle2Icon className="size-3.5 text-emerald-600" aria-hidden /> Changed in your draft. It&apos;s checked again when you publish.
        </p>
      ) : deciding ? (
        <form
          className="space-y-2 rounded-lg border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            decide(deciding, note);
          }}
        >
          <Label htmlFor={`why-${f.id}`}>{deciding === "dismissed" ? "Why is this fine as it is?" : "What should the legal advisor look at?"}</Label>
          <Textarea id={`why-${f.id}`} rows={2} maxLength={2000} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending || note.trim().length < 3}>
              {pending && <Loader2Icon className="animate-spin" aria-hidden />}
              {deciding === "dismissed" ? "Dismiss" : "Set aside"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDeciding(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-1">
          {f.replacement && onFix && f.status !== "dismissed" && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              title={`Replaces it with: ${f.replacement}`}
              onClick={() => {
                if (onFix(f)) compliance.markFixed(f.id);
                else toast.error("Those words aren't in the draft any more.");
              }}
            >
              <WrenchIcon aria-hidden />
              Apply the fix
            </Button>
          )}
          {canDecide && f.status !== "dismissed" && (
            <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => setDeciding("dismissed")}>
              Dismiss
            </Button>
          )}
          {canDecide && f.status === "open" && (
            <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => setDeciding("legal_review")}>
              <ScaleIcon aria-hidden />
              Needs legal review
            </Button>
          )}
          {canDecide && f.status !== "open" && (
            <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => decide("open", "")}>
              Open it again
            </Button>
          )}
        </div>
      )}
      {f.replacement && onFix && !fixed && f.status !== "dismissed" && (
        <p className="text-xs text-muted-foreground">
          The fix: &ldquo;{readable(f.replacement)}&rdquo;
        </p>
      )}
      {!state.ok && <FormMessage state={state} />}
    </li>
  );
}

/** How the check of a lesson or scenario stands, with everything it found. */
export function CompliancePanel({ dirty = false, ...props }: ListProps & { /** Unsaved changes are on screen. */ dirty?: boolean }) {
  const { compliance: c, canDecide } = props;
  const { check } = c;
  const busy = c.checking || c.running;
  const open = check?.findings.filter((f) => f.status !== "dismissed") ?? [];
  const dismissed = check?.findings.filter((f) => f.status === "dismissed") ?? [];
  const old = !!check && (dirty || check.edited || !!check.outdatedBy);
  const blocking = open.filter(isBlocking).length;
  return (
    <section aria-labelledby="compliance-title" id="compliance" className={cn("scroll-mt-24 space-y-3 rounded-xl border p-4", blocking > 0 && "border-red-300 dark:border-red-900")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 id="compliance-title" className="flex items-center gap-2 font-medium">
          {blocking > 0 ? <TriangleAlertIcon className="size-4 text-red-600" aria-hidden /> : <ShieldCheckIcon className="size-4" aria-hidden />}
          Compliance check
        </h3>
        <p className="min-w-52 flex-1 text-sm text-muted-foreground" role="status">
          {busy ? (
            <span className="flex items-center gap-2">
              <Loader2Icon className="size-4 animate-spin" aria-hidden />
              Comparing it with your law, cases and policy. This takes one to two minutes.
            </span>
          ) : !check ? (
            "Not checked yet."
          ) : (
            <>
              {open.length ? `Found ${countFindings(open)}` : "No conflicts found with what's in your library"}. Checked <LocalDate value={check.checkedAt} time />
              {check.sources > 0 && ` against ${check.sources} passages`}.
            </>
          )}
        </p>
        {c.canCheck && !busy && (
          <Button type="button" size="sm" variant="outline" disabled={dirty} title={dirty ? "Save your draft first" : undefined} onClick={() => void c.run("asked")}>
            {check ? "Check again" : "Check it now"} · {formatUsd(CHECK_COST)}
          </Button>
        )}
      </div>
      {!busy && old && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">
          {check.outdatedBy && !check.edited ? `${check.outdatedBy} since this was checked. Check it again.` : "It was edited after this check. It's checked again when it's published."}
        </p>
      )}
      {c.error && !busy && <FormMessage state={{ ok: false, message: c.error }} />}
      {open.length > 0 && (
        <ul className="space-y-2">
          {open.map((f) => (
            <FindingCard key={f.id} finding={f} {...props} />
          ))}
        </ul>
      )}
      {dismissed.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Dismissed ({dismissed.length})</summary>
          <ul className="mt-2 space-y-2">
            {dismissed.map((f) => (
              <FindingCard key={f.id} finding={f} {...props} />
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs text-muted-foreground">
        {ASSISTIVE_NOTE}
        {open.length > 0 && !canDecide && " Someone who can publish decides about findings."}
      </p>
    </section>
  );
}

/** For publishing although something serious is open, or without a check. The reason is kept. */
export function PublishWithReason({ why, publish, cancel, pending }: { why: string; publish: (note: string) => void; cancel: () => void; pending: boolean }) {
  const [note, setNote] = useState("");
  return (
    <form
      className="space-y-2 rounded-xl border border-red-300 bg-card p-4 dark:border-red-900"
      onSubmit={(e) => {
        e.preventDefault();
        publish(note.trim());
      }}
    >
      <p className="text-sm font-medium">{why}</p>
      <Label htmlFor="publish-note">Publish it anyway, because…</Label>
      <Textarea id="publish-note" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="text-xs text-muted-foreground">Your name and reason are kept with this version.</p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="destructive" disabled={pending || note.trim().length < 10}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          Publish anyway
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={cancel}>
          Not now
        </Button>
      </div>
    </form>
  );
}

/** The check of what trainees see now, when there's no draft to fix it in. */
export function PublishedCompliance({ initial, actions, canDecide, people, reason }: { initial: CheckState; actions: ComplianceActions; canDecide: boolean; people: Record<string, string>; /** Given when it was published although something was open. */ reason?: { note: string; by: string } }) {
  const compliance = useCompliance(initial, actions);
  return (
    <>
      {reason && (
        <p className="rounded-xl border bg-muted px-4 py-3 text-sm">
          <span className="font-medium">Published with a reason</span>
          {reason.by && ` by ${reason.by}`}: {reason.note}
        </p>
      )}
      <CompliancePanel compliance={compliance} canDecide={canDecide} people={people} />
    </>
  );
}
