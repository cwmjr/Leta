"use client";

import { useMemo, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLE_LABELS, type ActionState, type Cohort, type MemberRole, type MemberStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MemberActions } from "./member-actions";

export type PersonRow = {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
  status: MemberStatus;
  badgeNumber: string | null;
  cohortId: string | null;
};
export type Pair = { ftoUserId: string; traineeUserId: string };

type Props = {
  rows: PersonRow[];
  pairs: Pair[];
  cohorts: Cohort[];
  selfUserId: string;
  updateMember: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  setStatus: (membershipId: string, status: "active" | "disabled") => Promise<ActionState>;
  resend: (membershipId: string) => Promise<ActionState>;
  pairTrainees: (ftoUserId: string, traineeUserIds: string[]) => Promise<ActionState>;
  setTraineeFtos: (traineeUserId: string, ftoUserIds: string[]) => Promise<ActionState>;
  setCohort: (membershipIds: string[], cohortId: string | null) => Promise<ActionState>;
};

const FILTERS = [
  { id: "all", label: "Everyone" },
  { id: "trainee", label: "Trainees" },
  { id: "fto", label: "FTOs" },
  { id: "admin", label: "Admins" },
  { id: "unpaired", label: "Trainees without an FTO" },
  { id: "invited", label: "Not accepted yet" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];

const STATUS: Record<MemberStatus, { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  active: { label: "Active", variant: "secondary" },
  invited: { label: "Invited", variant: "outline" },
  disabled: { label: "No access", variant: "destructive" },
};

const report = (result: ActionState) => (result.ok ? toast.success(result.message ?? "Saved.") : toast.error(result.message ?? "That didn't work."));

/** Everyone in the agency, with who each trainee's FTO is and which cohort they're in, changed in place. */
export function PeopleTable(props: Props) {
  const { rows, pairs, cohorts, selfUserId } = props;
  const params = useSearchParams();
  const [filter, setFilter] = useState<Filter>(() => (FILTERS.some((f) => f.id === params.get("show")) ? (params.get("show") as Filter) : "all"));
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<PersonRow | null>(null);
  const [pending, startTransition] = useTransition();
  const [bulkFto, setBulkFto] = useState("");
  const [bulkCohort, setBulkCohort] = useState("");

  const ftos = useMemo(() => rows.filter((r) => r.role === "fto" && r.status !== "disabled"), [rows]);
  const nameOf = useMemo(() => new Map(rows.map((r) => [r.userId, r.name])), [rows]);
  const ftosOf = (traineeUserId: string) => pairs.filter((p) => p.traineeUserId === traineeUserId).map((p) => p.ftoUserId);
  const traineesOf = (ftoUserId: string) => pairs.filter((p) => p.ftoUserId === ftoUserId).length;
  const cohortName = new Map(cohorts.map((c) => [c.id, c.name]));

  const search = query.trim().toLowerCase();
  const shown = rows.filter((r) =>
    filter === "all"
      ? true
      : filter === "unpaired"
        ? r.role === "trainee" && r.status !== "disabled" && ftosOf(r.userId).length === 0
        : filter === "invited"
          ? r.status === "invited"
          : r.role === filter,
  ).filter((r) => `${r.name} ${r.email}`.toLowerCase().includes(search));
  const selectable = shown.filter((r) => r.role === "trainee");
  const chosen = rows.filter((r) => selected.includes(r.id));
  const run = (work: () => Promise<ActionState>, after?: () => void) =>
    startTransition(async () => {
      const result = await work();
      report(result);
      if (result.ok) after?.();
    });

  return (
    <div className="space-y-4">
      <Input type="search" aria-label="Find a member" placeholder="Search by name or email" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-sm" />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <Button key={f.id} type="button" size="sm" variant={filter === f.id ? "secondary" : "ghost"} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </Button>
        ))}
      </div>

      {chosen.length > 0 && (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-background/95 p-3 text-sm shadow-sm backdrop-blur" role="region" aria-label="Change the selected trainees">
          <span className="font-medium">{chosen.length === 1 ? "1 trainee selected" : `${chosen.length} trainees selected`}</span>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          <NativeSelect aria-label="FTO to pair them with" className="h-8 w-44" value={bulkFto} onChange={(e) => setBulkFto(e.target.value)}>
            <option value="">Choose an FTO</option>
            {ftos.map((f) => (
              <option key={f.userId} value={f.userId}>
                {f.name}
              </option>
            ))}
          </NativeSelect>
          <Button size="sm" variant="outline" disabled={!bulkFto || pending} onClick={() => run(() => props.pairTrainees(bulkFto, chosen.map((c) => c.userId)), () => setBulkFto(""))}>
            Pair
          </Button>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          <NativeSelect aria-label="Cohort to move them to" className="h-8 w-44" value={bulkCohort} onChange={(e) => setBulkCohort(e.target.value)}>
            <option value="">Choose a cohort</option>
            <option value="none">No cohort</option>
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <Button size="sm" variant="outline" disabled={!bulkCohort || pending} onClick={() => run(() => props.setCohort(chosen.map((c) => c.id), bulkCohort === "none" ? null : bulkCohort), () => setBulkCohort(""))}>
            Move
          </Button>
          <div className="flex-1" />
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
            Clear
          </Button>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{search ? "No members match your search." : filter === "unpaired" ? "Every trainee has an FTO." : filter === "invited" ? "Everyone has accepted their invitation." : "No one here."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  {selectable.length > 0 && (
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      aria-label="Select every trainee shown"
                      checked={selectable.every((r) => selected.includes(r.id))}
                      onChange={(e) => setSelected(e.target.checked ? [...new Set([...selected, ...selectable.map((r) => r.id)])] : selected.filter((id) => !selectable.some((r) => r.id === id)))}
                    />
                  )}
                </TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>FTO</TableHead>
                <TableHead>Cohort</TableHead>
                <TableHead className="hidden lg:table-cell">Badge / cadet #</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">More</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row) => {
                const trainee = row.role === "trainee";
                const theirFtos = trainee ? ftosOf(row.userId) : [];
                return (
                  <TableRow key={row.id} className={cn(row.status === "disabled" && "opacity-60")} data-state={selected.includes(row.id) ? "selected" : undefined}>
                    <TableCell>
                      {trainee && (
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          aria-label={`Select ${row.name}`}
                          checked={selected.includes(row.id)}
                          onChange={(e) => setSelected(e.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))}
                        />
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="font-medium">{row.name}</div>
                      <div className="text-xs text-muted-foreground">{row.email}</div>
                    </TableCell>
                    <TableCell>{ROLE_LABELS[row.role]}</TableCell>
                    <TableCell className="whitespace-normal">
                      {trainee ? (
                        <button
                          type="button"
                          className="rounded px-1 text-left text-sm hover:bg-muted hover:underline"
                          onClick={() => setEditing(row)}
                          // Starts with what's shown, so it can be said aloud to pick it.
                          aria-label={`${theirFtos.length ? theirFtos.map((id) => nameOf.get(id) ?? "Someone who left").join(", ") : "None yet"}: change the FTO for ${row.name}`}
                        >
                          {theirFtos.length ? theirFtos.map((id) => nameOf.get(id) ?? "Someone who left").join(", ") : <span className="text-amber-700">None yet</span>}
                        </button>
                      ) : row.role === "fto" ? (
                        <span className="text-sm text-muted-foreground">{traineesOf(row.userId) === 1 ? "1 trainee" : `${traineesOf(row.userId)} trainees`}</span>
                      ) : (
                        <span className="text-muted-foreground">–</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {trainee ? (
                        <NativeSelect
                          aria-label={`Cohort for ${row.name}`}
                          className="h-8 w-48"
                          value={row.cohortId ?? ""}
                          disabled={pending}
                          onChange={(e) => run(() => props.setCohort([row.id], e.target.value || null))}
                        >
                          <option value="">No cohort</option>
                          {cohorts.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </NativeSelect>
                      ) : (
                        <span className="text-muted-foreground">{row.cohortId ? cohortName.get(row.cohortId) : "–"}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">{row.badgeNumber || "–"}</TableCell>
                    <TableCell>
                      <Badge variant={STATUS[row.status].variant}>{STATUS[row.status].label}</Badge>
                    </TableCell>
                    <TableCell>
                      <MemberActions
                        member={{ id: row.id, name: row.name, role: row.role, status: row.status, cohortId: row.cohortId, badgeNumber: row.badgeNumber, isSelf: row.userId === selfUserId }}
                        cohorts={cohorts}
                        updateAction={props.updateMember}
                        disableAction={() => props.setStatus(row.id, "disabled")}
                        enableAction={() => props.setStatus(row.id, "active")}
                        resendAction={() => props.resend(row.id)}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {editing && (
        <FtoDialog
          key={editing.id}
          trainee={editing}
          ftos={ftos}
          current={ftosOf(editing.userId)}
          pending={pending}
          onClose={() => setEditing(null)}
          save={(ids) => run(() => props.setTraineeFtos(editing.userId, ids), () => setEditing(null))}
        />
      )}
    </div>
  );
}

function FtoDialog({ trainee, ftos, current, pending, onClose, save }: { trainee: PersonRow; ftos: PersonRow[]; current: string[]; pending: boolean; onClose: () => void; save: (ids: string[]) => void }) {
  const [chosen, setChosen] = useState(current);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>FTO for {trainee.name}</DialogTitle>
          <DialogDescription>Their FTOs review their tests and can give them work. With none, admins do.</DialogDescription>
        </DialogHeader>
        {ftos.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no FTOs yet. Invite one first.</p>
        ) : (
          <fieldset className="space-y-2">
            <legend className="sr-only">FTOs</legend>
            {ftos.map((f) => (
              <label key={f.userId} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={chosen.includes(f.userId)} onChange={(e) => setChosen(e.target.checked ? [...chosen, f.userId] : chosen.filter((id) => id !== f.userId))} />
                {f.name}
              </label>
            ))}
          </fieldset>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={() => save(chosen)}>
            Save FTOs
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
