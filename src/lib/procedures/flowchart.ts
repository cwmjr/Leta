import type { ProcedureStep } from "@/lib/library/types";

/** Text safe inside a Mermaid quoted label. */
export function mermaidLabel(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/"/g, "#quot;")
    .replace(/[<>]/g, (c) => (c === "<" ? "#lt;" : "#gt;"))
    .slice(0, 160);
}

/** A top-to-bottom Mermaid flowchart of the steps in order. Optional steps get dashed borders. */
export function flowchartFromSteps(steps: ProcedureStep[]): string {
  const live = steps.filter((s) => s.text.trim());
  if (live.length === 0) return "";
  const lines = ["flowchart TD"];
  live.forEach((s, i) => lines.push(`  s${i + 1}["${i + 1}. ${mermaidLabel(s.text)}"]`));
  for (let i = 1; i < live.length; i++) lines.push(`  s${i} --> s${i + 1}`);
  const optional = live.flatMap((s, i) => (s.required ? [] : [`s${i + 1}`]));
  if (optional.length) {
    lines.push("  classDef optional stroke-dasharray: 5 5");
    lines.push(`  class ${optional.join(",")} optional`);
  }
  return lines.join("\n");
}
