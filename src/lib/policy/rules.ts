// Department policy rules: "when a scenario is in these categories and/or involves these events,
// these forms and procedures are required". Pure so it can be unit-tested and reused by the
// scenario builder, grading and the compliance audit.

export type RuleForMatching = {
  id: string;
  active: boolean;
  categoryIds: string[];
  eventTagIds: string[];
  formIds: string[];
  procedureIds: string[];
};

export type ScenarioFacts = { categoryId: string | null; eventTagIds: string[] };

/**
 * A rule applies when it is active, has at least one trigger, the scenario's category is one of
 * its categories (or it lists none), and the scenario has every one of its event tags.
 */
export function ruleApplies(rule: RuleForMatching, facts: ScenarioFacts): boolean {
  if (!rule.active) return false;
  if (rule.categoryIds.length === 0 && rule.eventTagIds.length === 0) return false;
  if (rule.categoryIds.length > 0 && (!facts.categoryId || !rule.categoryIds.includes(facts.categoryId))) {
    return false;
  }
  const tags = new Set(facts.eventTagIds);
  return rule.eventTagIds.every((t) => tags.has(t));
}

/** The forms and procedures a scenario requires, with the rules that require each one. */
export function requirementsFor(rules: RuleForMatching[], facts: ScenarioFacts) {
  const forms = new Map<string, string[]>();
  const procedures = new Map<string, string[]>();
  for (const rule of rules) {
    if (!ruleApplies(rule, facts)) continue;
    for (const id of rule.formIds) forms.set(id, [...(forms.get(id) ?? []), rule.id]);
    for (const id of rule.procedureIds) procedures.set(id, [...(procedures.get(id) ?? []), rule.id]);
  }
  return { forms, procedures };
}
