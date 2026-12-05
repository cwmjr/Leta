import "server-only";
import { isUuid } from "@/lib/learn/store";
import { listCohorts, type CohortName } from "./store";

/** The cohort a dashboard's address asks for, if the agency has it. */
export async function cohortScope(agencyId: string, searchParams: Promise<Record<string, string | string[] | undefined>>): Promise<{ cohorts: CohortName[]; cohort: CohortName | null }> {
  const [{ cohort }, cohorts] = await Promise.all([searchParams, listCohorts(agencyId)]);
  return { cohorts, cohort: typeof cohort === "string" && isUuid(cohort) ? (cohorts.find((c) => c.id === cohort) ?? null) : null };
}
