"use client";

import Link from "next/link";
import { placeName } from "@/lib/law/places";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChoiceGroup } from "@/components/forms/choice-group";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import type { ActionState, Agency } from "@/lib/types";

export function SettingsForm({
  agency,
  action,
}: {
  agency: Pick<Agency, "name" | "jurisdiction" | "primary_color" | "settings" | "slug" | "state" | "county" | "city">;
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
}) {
  const [state, form] = useActionForm(action);
  const [builds, setBuilds] = useState(agency.settings.fto_builds_training === true || agency.settings.fto_can_publish);
  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);

  return (
    <form {...form} className="max-w-xl space-y-6">
      <section className="space-y-4">
        <h2 className="font-medium">Agency Profile</h2>
        <div className="space-y-2">
          <Label htmlFor="name">Agency name</Label>
          <Input id="name" name="name" defaultValue={agency.name} required />
          <FieldError state={state} name="name" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="jurisdiction">Jurisdiction</Label>
          <Input
            id="jurisdiction"
            name="jurisdiction"
            defaultValue={agency.jurisdiction ?? ""}
            placeholder="City of Springfield"
          />
          <p className="text-xs text-muted-foreground">
            In {placeName({ jurisdiction: agency.state, county: agency.county, city: agency.city }) || "no state yet"}. Change that under{" "}
            <Link href={`/a/${agency.slug}/build/laws`} className="underline">
              Laws
            </Link>
            . Your address is /a/{agency.slug}; a platform admin can change it.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="primaryColor">Brand color</Label>
          <div className="flex items-center gap-2">
            <Input
              id="primaryColor"
              name="primaryColor"
              defaultValue={agency.primary_color ?? ""}
              placeholder="#1e3a5f"
              className="max-w-40 font-mono"
            />
            {agency.primary_color && (
              <span
                className="size-8 rounded-md border"
                style={{ backgroundColor: agency.primary_color }}
                aria-hidden
              />
            )}
          </div>
          <p className="text-xs text-muted-foreground">Pick a dark color so white text stays readable.</p>
          <FieldError state={state} name="primaryColor" />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-medium">Permissions</h2>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="ftoBuilds"
            checked={builds}
            onChange={(e) => setBuilds(e.target.checked)}
            className="mt-0.5 size-4 accent-primary"
          />
          <span>
            <span className="font-medium">FTOs build lessons and scenarios</span>
            <span className="block text-muted-foreground">
              They get the Studio, where they write drafts. Off: only admins see the Studio, and FTOs review and assign what&apos;s published.
            </span>
          </span>
        </label>
        <label className={`ml-7 flex items-start gap-3 text-sm ${builds ? "" : "opacity-50"}`}>
          <input
            type="checkbox"
            name="ftoCanPublish"
            defaultChecked={agency.settings.fto_can_publish}
            disabled={!builds}
            className="mt-0.5 size-4 accent-primary"
          />
          <span>
            <span className="font-medium">and publish them</span>
            <span className="block text-muted-foreground">Off: an agency admin publishes what FTOs write.</span>
          </span>
        </label>
        <ChoiceGroup
          legend="The tutor searches"
          name="tutorScope"
          defaultValue={agency.settings.tutor_scope}
          choices={[
            { value: "training_set", label: "Your training set", hint: "Only the statutes and cases you train on" },
            { value: "whole_library", label: "The whole law library", hint: "Others are labeled \"outside training set\"" },
          ]}
        />
      </section>

      {!state.ok && <FormMessage state={state} />}
      <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
    </form>
  );
}
