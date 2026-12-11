"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { Loader2Icon, UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceGroup } from "@/components/forms/choice-group";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { MAX_LISTED, linesFor, parseInviteList } from "@/lib/invite-list";
import { useActionForm } from "@/components/forms/use-action-form";
import { initialActionState, type ActionState, type Cohort, type MemberRole } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { ListInviteState } from "./actions";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;
type ListAction = (input: { people: { name: string; email: string; badge: string | null }[]; role: MemberRole; cohortId: string | null; ftoUserId: string | null }) => Promise<ListInviteState>;
type Fto = { userId: string; name: string };
type Mode = "one" | "list";

const MAX_PROBLEMS_SHOWN = 8;

export function InviteMemberDialog({ action, inviteList, cohorts, ftos = [] }: { action: Action; inviteList: ListAction; cohorts: Cohort[]; /** To pair new trainees with straight away. */ ftos?: Fto[] }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("one");
  const close = () => {
    setOpen(false);
    setMode("one");
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogTrigger className={buttonVariants()}>
        <UserPlusIcon aria-hidden />
        Invite people
      </DialogTrigger>
      <DialogContent className={mode === "list" ? "sm:max-w-2xl" : "sm:max-w-md"}>
        <DialogHeader>
          <DialogTitle>Invite People</DialogTitle>
          <DialogDescription>
            New people get an email from you to set a password. The link lasts 24 hours. Anyone who already has an
            Elassan login is added right away and emailed to say so.
          </DialogDescription>
        </DialogHeader>
        <div role="group" aria-label="Invite" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {(["one", "list"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn("rounded-md px-3 py-1.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50", mode === m ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {m === "one" ? "One person" : "A list of people"}
            </button>
          ))}
        </div>
        {mode === "one" ? <OnePerson action={action} cohorts={cohorts} ftos={ftos} onDone={close} /> : <ListOfPeople inviteList={inviteList} cohorts={cohorts} ftos={ftos} onDone={close} />}
      </DialogContent>
    </Dialog>
  );
}

function OnePerson({ action, cohorts, ftos, onDone }: { action: Action; cohorts: Cohort[]; ftos: Fto[]; onDone: () => void }) {
  const [role, setRole] = useState<MemberRole>("trainee");
  const [state, form] = useActionForm(async (prev: ActionState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result.ok) {
      toast.success(result.message ?? "Invitation sent.");
      onDone();
      return initialActionState;
    }
    return result;
  });

  return (
    <form {...form} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="invite-name">Full name</Label>
        <Input id="invite-name" name="fullName" autoComplete="off" required />
        <FieldError state={state} name="fullName" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="invite-email">Email</Label>
        <Input id="invite-email" name="email" type="email" autoComplete="off" required />
        <FieldError state={state} name="email" />
      </div>
      <RoleChoice legend="Role" name="role" value={role} onChange={setRole} />
      <div className="space-y-2">
        <Label htmlFor="invite-badge">Badge / cadet # (optional)</Label>
        <Input id="invite-badge" name="badgeNumber" autoComplete="off" className="max-w-48" />
      </div>
      {role === "trainee" && <TraineeFields idPrefix="invite" cohorts={cohorts} ftos={ftos} />}
      {!state.ok && <FormMessage state={state} />}
      <DialogFooter>
        <SubmitButton pendingLabel="Sending…">Send invitation</SubmitButton>
      </DialogFooter>
    </form>
  );
}

function ListOfPeople({ inviteList, cohorts, ftos, onDone }: { inviteList: ListAction; cohorts: Cohort[]; ftos: Fto[]; onDone: () => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [role, setRole] = useState<MemberRole>("trainee");
  const [ftoUserId, setFtoUserId] = useState(ftos.length === 1 ? ftos[0].userId : "");
  const [cohortId, setCohortId] = useState("");
  const [result, setResult] = useState<ListInviteState | null>(null);
  const [pending, startTransition] = useTransition();
  const { people, problems } = useMemo(() => parseInviteList(text), [text]);
  const tooMany = people.length > MAX_LISTED;
  const nameless = people.filter((p) => !p.name).length;
  const count = people.length === 1 ? "1 person" : `${people.length} people`;

  const submit = () =>
    startTransition(async () => {
      const trainee = role === "trainee";
      const done = await inviteList({
        people: people.map(({ name, email, badge }) => ({ name, email, badge })),
        role,
        cohortId: trainee && cohortId ? cohortId : null,
        ftoUserId: trainee && ftoUserId ? ftoUserId : null,
      });
      if (done.ok) {
        toast.success(done.message ?? "Invitations sent.");
        onDone();
        return;
      }
      // Whoever wasn't invited stays in the box, to fix or try again.
      const left = [...(done.failed ?? []).map((f) => f.email), ...(done.notSent ?? [])];
      if (left.length) setText(linesFor(text, people, left));
      setResult(done);
    });

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={`${id}-list`}>Names and emails</Label>
        <Textarea
          id={`${id}-list`}
          rows={7}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setResult(null);
          }}
          placeholder={"Jordan Smith, jordan.smith@springfield.gov\nSam Lee, sam.lee@springfield.gov, C-104"}
          aria-describedby={`${id}-help`}
          className="font-mono text-sm"
          spellCheck={false}
        />
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          One person per line: their name and email, and a badge or cadet number if you like. You can paste columns
          straight from a spreadsheet.
        </p>
      </div>

      {(people.length > 0 || problems.length > 0) && (
        <section aria-label="What will be sent" aria-live="polite" className="space-y-3">
          {people.length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-lg border">
              <table className="w-full text-sm">
                <caption className="sr-only">People to invite</caption>
                <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-1.5 font-medium">Name</th>
                    <th scope="col" className="px-3 py-1.5 font-medium">Email</th>
                    <th scope="col" className="px-3 py-1.5 font-medium">Badge / cadet #</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {people.map((p) => (
                    <tr key={p.email}>
                      <td className="px-3 py-1.5">{p.name || <span className="text-muted-foreground">They&apos;ll add it</span>}</td>
                      <td className="px-3 py-1.5 break-all">{p.email}</td>
                      <td className="px-3 py-1.5">{p.badge ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {nameless > 0 && (
            <p className="text-xs text-muted-foreground">
              {nameless === 1 ? "1 person has" : `${nameless} people have`} no name here. They type it when they set their password; until then the list shows their email.
            </p>
          )}
          {problems.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              <p className="font-medium">
                {problems.length === 1 ? "1 line" : `${problems.length} lines`} won&apos;t be sent until you fix {problems.length === 1 ? "it" : "them"}:
              </p>
              <ul className="mt-1 space-y-0.5">
                {problems.slice(0, MAX_PROBLEMS_SHOWN).map((p) => (
                  <li key={p.line}>
                    Line {p.line}: {p.message}
                  </li>
                ))}
                {problems.length > MAX_PROBLEMS_SHOWN && <li>And {problems.length - MAX_PROBLEMS_SHOWN} more.</li>}
              </ul>
            </div>
          )}
          {tooMany && <p className="text-sm text-destructive">That&apos;s more than {MAX_LISTED}. Invite them in smaller groups.</p>}
        </section>
      )}

      <RoleChoice legend="Everyone's role" value={role} onChange={setRole} />
      {role === "trainee" && <TraineeFields idPrefix={id} cohorts={cohorts} ftos={ftos} fto={{ value: ftoUserId, onChange: setFtoUserId }} cohort={{ value: cohortId, onChange: setCohortId }} />}

      {result && !result.ok && (
        <div role="alert" className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
          <p>{result.message}</p>
          {(result.failed ?? []).length > 0 && (
            <ul className="list-disc pl-5 text-muted-foreground">
              {(result.failed ?? []).map((f) => (
                <li key={f.email}>
                  {f.email}: {f.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <DialogFooter>
        <Button type="button" disabled={pending || people.length === 0 || tooMany} onClick={submit}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {pending ? `Sending ${people.length === 1 ? "1 invitation" : `${people.length} invitations`}…` : people.length ? `Invite ${count}` : "Invite"}
        </Button>
      </DialogFooter>
    </div>
  );
}

const ROLES = [
  { value: "trainee", label: "Trainee" },
  { value: "fto", label: "FTO" },
  { value: "admin", label: "Agency admin" },
];

function RoleChoice({ legend, name, value, onChange }: { legend: string; name?: string; value: MemberRole; onChange: (role: MemberRole) => void }) {
  return <ChoiceGroup legend={legend} name={name} value={value} onChange={(v) => onChange(v as MemberRole)} choices={ROLES} className="grid-cols-3" />;
}

/** Up to this many FTOs or cohorts show as buttons; more, as a dropdown. */
const AS_BUTTONS = 4;

type Controlled = { value: string; onChange: (value: string) => void };

/**
 * The FTO and cohort a new trainee starts with: buttons when there are a few to choose from, a dropdown when there
 * are many. Form fields by name, or controlled when `fto` and `cohort` are given.
 */
function TraineeFields({ idPrefix, cohorts, ftos, fto, cohort }: { idPrefix: string; cohorts: Cohort[]; ftos: Fto[]; fto?: Controlled; cohort?: Controlled }) {
  const ftoChoices = [{ value: "", label: "Choose later" }, ...ftos.map((f) => ({ value: f.userId, label: f.name }))];
  const cohortChoices = [{ value: "", label: "No cohort" }, ...cohorts.map((c) => ({ value: c.id, label: c.name }))];
  const pick = (label: string, field: string, choices: { value: string; label: string }[], controlled: Controlled | undefined, initial: string) =>
    choices.length <= AS_BUTTONS + 1 ? (
      <ChoiceGroup legend={label} name={controlled ? undefined : field} choices={choices} {...(controlled ? { value: controlled.value, onChange: controlled.onChange } : { defaultValue: initial })} />
    ) : (
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-${field}`}>{label}</Label>
        <NativeSelect
          id={`${idPrefix}-${field}`}
          name={controlled ? undefined : field}
          {...(controlled ? { value: controlled.value, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => controlled.onChange(e.target.value) } : { defaultValue: initial })}
        >
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
      </div>
    );
  return (
    <>
      {ftos.length > 0 && pick("FTO", "ftoUserId", ftoChoices, fto, ftos.length === 1 ? ftos[0].userId : "")}
      {pick("Cohort", "cohortId", cohortChoices, cohort, "")}
    </>
  );
}
