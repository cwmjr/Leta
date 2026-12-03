import type { Metadata } from "next";
import { LinkIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import type { MemberRole } from "@/lib/types";
import { addPairing, removePairing } from "./actions";
import { AddPairingForm, RemovePairingButton } from "./pairing-forms";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "FTO pairings" };

type Member = { user_id: string; role: MemberRole; profile: { full_name: string; email: string } | null };

export default function PairingsPage({ params }: PageProps<"/a/[agency]/admin/pairings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PairingsPageContent params={params} />
    </Suspense>
  );
}

async function PairingsPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/pairings">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const [{ data: memberData }, { data: pairData }] = await Promise.all([
    supabase
      .from("memberships")
      .select("user_id, role, profile:profiles(full_name, email)")
      .eq("agency_id", agency.id)
      .neq("status", "disabled"),
    supabase
      .from("fto_trainees")
      .select("fto_user_id, trainee_user_id")
      .eq("agency_id", agency.id),
  ]);
  const members = (memberData ?? []) as unknown as Member[];
  const pairs = pairData ?? [];

  const nameOf = (id: string) => {
    const p = members.find((m) => m.user_id === id)?.profile;
    return p?.full_name || p?.email || "Unknown";
  };
  const supervisors = members
    .filter((m) => m.role === "fto" || m.role === "admin")
    .sort((a, b) => nameOf(a.user_id).localeCompare(nameOf(b.user_id)));
  const trainees = members
    .filter((m) => m.role === "trainee")
    .sort((a, b) => nameOf(a.user_id).localeCompare(nameOf(b.user_id)));
  const pairedTrainees = new Set(pairs.map((p) => p.trainee_user_id));
  const unpaired = trainees.filter((t) => !pairedTrainees.has(t.user_id));

  const option = (m: Member) => ({ id: m.user_id, label: nameOf(m.user_id) });

  return (
    <>
      <PageHeader
        title="FTO pairings"
        description="FTOs review and assign work to the trainees they're paired with. A trainee can have more than one FTO."
      />

      {supervisors.length === 0 || trainees.length === 0 ? (
        <EmptyState icon={LinkIcon} title="Nothing to pair yet">
          Invite at least one FTO and one trainee on the People page first.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          <AddPairingForm
            action={addPairing.bind(null, slug)}
            supervisors={supervisors.map(option)}
            trainees={trainees.map(option)}
          />

          {unpaired.length > 0 && (
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Not paired yet:</span>{" "}
              {unpaired.map((t) => nameOf(t.user_id)).join(", ")}. Their work goes to agency admins.
            </p>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {supervisors.map((s) => {
              const mine = pairs.filter((p) => p.fto_user_id === s.user_id);
              return (
                <Card key={s.user_id}>
                  <CardHeader>
                    <CardTitle className="text-base">
                      {nameOf(s.user_id)}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {s.role === "admin" ? "Agency admin" : "FTO"}
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {mine.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No trainees.</p>
                    ) : (
                      <ul className="divide-y">
                        {mine.map((p) => (
                          <li key={p.trainee_user_id} className="flex items-center justify-between py-2 text-sm">
                            {nameOf(p.trainee_user_id)}
                            <RemovePairingButton
                              label={`Unpair ${nameOf(p.trainee_user_id)} from ${nameOf(s.user_id)}`}
                              action={removePairing.bind(null, slug, p.fto_user_id, p.trainee_user_id)}
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
