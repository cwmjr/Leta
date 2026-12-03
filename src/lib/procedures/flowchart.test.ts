import { describe, expect, it } from "vitest";
import { flowchartFromSteps, mermaidLabel } from "./flowchart";

const step = (text: string, required = true) => ({ id: text, text, required, note: "" });

describe("procedure flowcharts", () => {
  it("escapes characters that would break a Mermaid label", () => {
    expect(mermaidLabel('Say "stop" <loudly>')).toBe("Say #quot;stop#quot; #lt;loudly#gt;");
  });

  it("chains the steps in order and dashes optional ones", () => {
    expect(flowchartFromSteps([step("Separate the parties"), step("Photograph injuries", false), step("Complete the form")])).toBe(
      [
        "flowchart TD",
        '  s1["1. Separate the parties"]',
        '  s2["2. Photograph injuries"]',
        '  s3["3. Complete the form"]',
        "  s1 --> s2",
        "  s2 --> s3",
        "  classDef optional stroke-dasharray: 5 5",
        "  class s2 optional",
      ].join("\n"),
    );
  });

  it("ignores blank steps", () => {
    expect(flowchartFromSteps([step("  ")])).toBe("");
  });
});
