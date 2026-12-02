// Copies the runtime assets pdf.js loads by URL (its worker, image decoders compiled to WebAssembly,
// the standard PDF fonts, character maps and colour profiles) into public/pdfjs/<version>/, so form
// uploads render scanned and fillable PDFs correctly without a CDN. Runs on install, dev and build.
// The folder is git-ignored; the version in the path keeps browser caches correct after upgrades.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const pkgDir = join("node_modules", "pdfjs-dist");
if (!existsSync(pkgDir)) {
  console.warn("pdfjs-dist is not installed; skipping asset copy.");
  process.exit(0);
}
const { version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
const root = join("public", "pdfjs");
const target = join(root, version);

if (existsSync(join(target, ".complete")) && existsSync(join(target, "pdf.worker.min.mjs"))) process.exit(0);

// Drop assets from older versions.
if (existsSync(root)) {
  for (const entry of readdirSync(root)) if (entry !== version) rmSync(join(root, entry), { recursive: true, force: true });
}
mkdirSync(target, { recursive: true });

// Skip the QuickJS engine: LETA never runs JavaScript embedded in uploaded PDFs.
cpSync(join(pkgDir, "wasm"), join(target, "wasm"), {
  recursive: true,
  filter: (src) => !/quickjs/i.test(src),
});
for (const dir of ["standard_fonts", "cmaps", "iccs"]) {
  cpSync(join(pkgDir, dir), join(target, dir), { recursive: true });
}
// The browser loads the worker by URL (see src/lib/forms/render-source.ts).
cpSync(join(pkgDir, "build", "pdf.worker.min.mjs"), join(target, "pdf.worker.min.mjs"));
cpSync(join(pkgDir, "LICENSE"), join(target, "LICENSE"));
cpSync(join(pkgDir, "package.json"), join(target, ".complete"));
console.log(`Copied pdf.js ${version} assets to ${target}`);
