import { PageHeader } from "@/components/shell/empty-state";
import type { StepKey } from "@/lib/build/steps";
import { loadBuildSteps } from "@/lib/build/store";
import { NextStep, StepBar } from "./steps";

export { StepCard } from "./steps";

/** One step of Build: every step across the top, this one's title and what it's for, its content, and on to the next. */
export async function StepPage({ agencyId, slug, current, description, actions, children }: { agencyId: string; slug: string; current: StepKey; description: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  const { steps } = await loadBuildSteps(agencyId);
  const base = `/a/${slug}`;
  const at = steps.findIndex((s) => s.key === current);
  return (
    <>
      <StepBar base={base} steps={steps} current={current} />
      <PageHeader title={`Step ${at + 1}: ${steps[at].title}`} description={description} actions={actions} />
      <div className="space-y-6">{children}</div>
      <NextStep base={base} steps={steps} current={current} />
    </>
  );
}
