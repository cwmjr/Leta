import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

/**
 * People at agencies are never shown how Elassan does its work or what that costs: their subscription covers it. This
 * reads every string and piece of JSX text they could see. The words that say something was done automatically, and
 * could be wrong, have to stay.
 */
const HIDDEN = /\bAI\b|\bA\.I\.|artificial intelligence|\bLLMs?\b|language model|\bClaude\b|\bAnthropic\b|\bOpenAI\b|\bGPT\b|\b\d*k? tokens\b/i;
/** Codes in the data ("ai"), and routes, aren't text. */
const isCode = (text: string) => /^[a-z0-9_\-/[\]]*$/.test(text);

/** Only the platform's own admins see these, or they're for the server log. */
const EXEMPT = ["src/app/platform/", "src/lib/ai/", "src/components/insights/ai-usage.tsx"];
/** The one line in a shared file that only platform admins are shown. */
const EXEMPT_TEXT = ["AI for the shared library this month:"];

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.posix.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.tsx?$/.test(p) && !/\.(test|d)\.tsx?$/.test(p) ? [p] : [];
  });
}

it("says nothing about AI, models or tokens to people at agencies", () => {
  const found: string[] = [];
  for (const file of files("src").filter((f) => !EXEMPT.some((e) => f.startsWith(e)))) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node: ts.Node) => {
      const isText = ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
      if (isText && !ts.isImportDeclaration(node.parent)) {
        const text = node.text.replace(/\s+/g, " ").trim();
        if (HIDDEN.test(text) && !isCode(text) && !EXEMPT_TEXT.some((t) => text.includes(t))) found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${text.slice(0, 120)}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(found).toEqual([]);
}, 30_000);
