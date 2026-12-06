"use client";

import { useActionState } from "react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { LocalDate } from "@/components/shell/local-date";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { SUPPORT_HOURS, SUPPORT_NEVER_SEES, SUPPORT_SECTIONS, SUPPORT_SEES, isSupportSection, type SupportContact, type SupportOverview } from "@/lib/support/types";
import { initialActionState, type ActionState } from "@/lib/types";

type Props = {
  overview: SupportOverview;
  contacts: SupportContact[];
  grant: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  end: (id: string) => Promise<ActionState>;
};

/** Letting the platform's support look at the agency, and seeing what they looked at. */
export function SupportAccess({ overview, contacts, grant, end }: Props) {
  const [state, action] = useActionState(grant, initialActionState);
  const live = overview.grants.filter((g) => g.live);
  const past = overview.grants.filter((g) => !g.live);
  return (
    <section id="support" aria-labelledby="support-title" className="max-w-2xl scroll-mt-24 space-y-4 border-t pt-8">
      <div className="space-y-1">
        <h2 id="support-title" className="text-lg font-semibold">
          Support access
        </h2>
        <p className="text-sm text-muted-foreground">The people who run Elassan can&apos;t see your agency&apos;s training. If you need their help, you can let one of them look for a while.</p>
      </div>
      <dl className="space-y-1 rounded-xl border bg-card p-4 text-sm">
        <dt className="font-medium">They see</dt>
        <dd className="text-muted-foreground">{SUPPORT_SEES}</dd>
        <dt className="pt-1 font-medium">They never see</dt>
        <dd className="text-muted-foreground">{SUPPORT_NEVER_SEES}</dd>
      </dl>
      {live.length > 0 && (
        <ul className="divide-y rounded-xl border">
          {live.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-48 flex-1">
                <p className="flex items-center gap-2 font-medium">
                  {g.name ?? "Someone who has left"} <Badge>Can look now</Badge>
                </p>
                <p className="text-muted-foreground">
                  Until <LocalDate value={g.expiresAt} time /> · {g.reason}
                </p>
              </div>
              <ConfirmActionButton label={`End ${g.name ?? "this"}'s access`} action={end.bind(null, g.id)}>
                End now
              </ConfirmActionButton>
            </li>
          ))}
        </ul>
      )}
      <form action={action} className="space-y-4 rounded-xl border p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="support-contact">Let in</Label>
            <NativeSelect id="support-contact" name="contact" required defaultValue={contacts.length === 1 ? contacts[0].id : ""}>
              {contacts.length !== 1 && <option value="">Choose someone</option>}
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name ? `${c.full_name} (${c.email})` : c.email}
                </option>
              ))}
            </NativeSelect>
            <FieldError state={state} name="contact" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="support-hours">For</Label>
            <NativeSelect id="support-hours" name="hours" defaultValue="24">
              {Object.entries(SUPPORT_HOURS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
            <FieldError state={state} name="hours" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="support-reason">What should they look at?</Label>
          <Input id="support-reason" name="reason" required minLength={5} maxLength={500} placeholder="Our storage form won't publish" />
          <FieldError state={state} name="reason" />
        </div>
        <FormMessage state={state} />
        <SubmitButton variant="outline">Let them look</SubmitButton>
      </form>
      {(past.length > 0 || overview.log.length > 0) && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">What support looked at</summary>
          <div className="mt-3 space-y-4">
            {overview.log.length === 0 ? (
              <p className="text-muted-foreground">Nothing so far.</p>
            ) : (
              <ul className="divide-y rounded-xl border">
                {overview.log.map((l, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-x-4 px-4 py-2">
                    <span>
                      {l.name ?? "Someone who has left"}: {l.target && isSupportSection(l.target) ? SUPPORT_SECTIONS[l.target] : l.target}
                    </span>
                    <span className="text-muted-foreground">
                      <LocalDate value={l.at} time />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {past.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-medium">Earlier access</h3>
                <ul className="divide-y rounded-xl border">
                  {past.map((g) => (
                    <li key={g.id} className="px-4 py-2">
                      {g.name ?? "Someone who has left"}, let in by {g.grantedBy ?? "someone who has left"} on <LocalDate value={g.createdAt} />
                      <span className="block text-muted-foreground">
                        {g.reason} · {g.revokedAt ? "ended" : "ran out"} <LocalDate value={g.revokedAt ?? g.expiresAt} time />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
