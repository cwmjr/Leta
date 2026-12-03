// Generates a fictional policy-manual excerpt for development and tests:
//   fixtures/documents/sample-policy-manual.pdf
//
//   node scripts/make-sample-policy.mts
//
// The agency, policy numbers and form names are invented. It has a running header and page
// footer on every page (indexing should drop them), numbered headings, and rules that name the
// sample storage form in fixtures/forms, so the AI setup proposals have something to find.

import { mkdirSync, writeFileSync } from "node:fs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const W = 612;
const H = 792;
const M = 60;

type Block = { kind: "h1" | "h2" | "h3" | "p" | "li"; text: string };

const PAGES: Block[][] = [
  [
    { kind: "h1", text: "CHAPTER 4 VEHICLES" },
    { kind: "h2", text: "4.12 Vehicle Storage and Impound" },
    { kind: "h3", text: "4.12.1 Purpose" },
    { kind: "p", text: "This policy sets out when officers may store or impound a vehicle and how each storage is documented." },
    { kind: "h3", text: "4.12.2 When a Vehicle Is Stored" },
    {
      kind: "p",
      text: "Officers shall store a vehicle when the driver is arrested and no licensed passenger can take custody of it, when the vehicle is evidence, when it is parked unlawfully and creates a traffic hazard, or when its registration has been expired for more than 60 days.",
    },
    { kind: "h3", text: "4.12.3 Inventory" },
    {
      kind: "p",
      text: "Before the vehicle is towed, the officer shall inventory the passenger compartment, glove box and trunk, and list every item of value on the Vehicle Storage/Impound Report (Form SC-0000). Locked containers are listed but not opened.",
    },
    { kind: "h3", text: "4.12.4 Documentation" },
    {
      kind: "p",
      text: "Every stored vehicle requires a completed Vehicle Storage/Impound Report (Form SC-0000) before the end of the officer's shift. The time of tow is the time the tow truck takes control of the vehicle, not the time of the call. Record the full 17-character VIN from the dashboard plate, never from the registration card.",
    },
    { kind: "h3", text: "4.12.5 Procedure" },
    { kind: "li", text: "1. Notify dispatch of the tow and the reason for it." },
    { kind: "li", text: "2. Request the next rotation tow company through dispatch." },
    { kind: "li", text: "3. Inventory the vehicle, with the driver present when possible." },
    { kind: "li", text: "4. Photograph all four sides of the vehicle and any damage." },
    { kind: "li", text: "5. Complete Form SC-0000 and give the driver the release instructions." },
  ],
  [
    { kind: "h1", text: "CHAPTER 5 DOMESTIC VIOLENCE" },
    { kind: "h2", text: "5.3 Domestic Violence Arrests" },
    { kind: "h3", text: "5.3.1 Arrest Required" },
    {
      kind: "p",
      text: "Officers shall arrest when there is probable cause to believe a domestic battery occurred within the previous 24 hours, whether or not the victim wants an arrest. When both parties have used force, the officer shall identify and arrest the primary aggressor only.",
    },
    { kind: "h3", text: "5.3.2 Victim Notice" },
    {
      kind: "p",
      text: "After any domestic violence arrest, the officer shall give the victim a Victim Rights Notice (Form VRN-1) and state in the arrest report narrative that the notice was given and to whom.",
    },
    { kind: "h3", text: "5.3.3 Report Requirements" },
    {
      kind: "p",
      text: "The narrative shall describe every visible injury, the statements of each party in their own words, the relationship between the parties, and whether any children were present or heard the incident. Photographs of injuries are attached to the report.",
    },
  ],
  [
    { kind: "h1", text: "CHAPTER 6 REPORT WRITING" },
    { kind: "h2", text: "6.1 Narrative Standards" },
    {
      kind: "p",
      text: "Write the narrative in the first person and the past tense, in the order events happened. Use the 24-hour clock for every time. Name each person in full the first time they appear and by last name afterward.",
    },
    {
      kind: "p",
      text: "State facts, not conclusions: describe what the officer saw, heard and smelled that led to each decision. Do not use the word alleged to describe what the officer personally observed.",
    },
    { kind: "h2", text: "6.2 Review" },
    {
      kind: "p",
      text: "A supervisor reviews every arrest report before the end of the shift. A report returned for correction is resubmitted within one working day.",
    },
  ],
];

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const doc = await PDFDocument.create();
doc.setTitle("Sample County PD Policy Manual excerpt (fictional)");
const font = await doc.embedFont(StandardFonts.TimesRoman);
const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
const ink = rgb(0.1, 0.1, 0.1);

PAGES.forEach((blocks, i) => {
  const page: PDFPage = doc.addPage([W, H]);
  page.drawText("Sample County Police Department Policy Manual (fictional, for training only)", { x: M, y: H - 40, size: 8, font, color: ink });
  page.drawText(`Page ${i + 1} of ${PAGES.length}`, { x: W / 2 - 25, y: 30, size: 8, font, color: ink });

  let y = H - 80;
  for (const b of blocks) {
    const size = b.kind === "h1" ? 13 : b.kind === "h2" ? 12 : b.kind === "h3" ? 11 : 11;
    const f = b.kind === "p" || b.kind === "li" ? font : bold;
    const indent = b.kind === "li" ? 18 : 0;
    y -= b.kind === "p" ? 4 : b.kind === "li" ? 0 : 10;
    for (const line of wrap(b.text, f, size, W - 2 * M - indent)) {
      page.drawText(line, { x: M + indent, y, size, font: f, color: ink });
      y -= size + 4;
    }
  }
});

mkdirSync("fixtures/documents", { recursive: true });
writeFileSync("fixtures/documents/sample-policy-manual.pdf", await doc.save());
console.log("Wrote fixtures/documents/sample-policy-manual.pdf");
