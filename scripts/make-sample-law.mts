// Generates a fictional criminal code for development and tests:
//   fixtures/law/sample-criminal-code.pdf
//
//   node scripts/make-sample-law.mts
//
// Every section is invented, and so are the ordinances and the court opinion next to it. It has a
// contents page, running headers and footers, and chapters and parts, like a real code export. The
// arrest and storage sections line up with fixtures/documents/sample-policy-manual.pdf, so the
// tutor has law and policy to compare.

import { mkdirSync, writeFileSync } from "node:fs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const W = 612;
const H = 792;
const M = 64;

type Section = { number: string; heading: string; body: string[] };
type Part = { name: string | null; sections: Section[] };
type Chapter = { name: string; parts: Part[] };

const CHAPTERS: Chapter[] = [
  {
    name: "CHAPTER 5 OFFENSES AGAINST THE PERSON",
    parts: [
      {
        name: "Part 1 Assault and Battery",
        sections: [
          {
            number: "90-5-101",
            heading: "Definitions",
            body: [
              "As used in this part:",
              "(1) \"Bodily injury\" means physical pain, illness, or any impairment of physical condition.",
              "(2) \"Substantial bodily injury\" means bodily injury that creates temporary disfigurement, or the temporary loss or impairment of the function of any body part, but is not serious bodily injury.",
              "(3) \"Serious bodily injury\" means bodily injury that creates a substantial risk of death, or causes permanent disfigurement or the protracted loss of the function of any body part.",
              "(4) \"Cohabitant\" means a person who is or was a spouse of the actor, who resides or has resided in the same residence as the actor, who is related by blood or marriage to the actor, or who has a child in common with the actor.",
            ],
          },
          {
            number: "90-5-102",
            heading: "Assault",
            body: [
              "(1) A person commits assault if the person:",
              "(a) attempts, with unlawful force, to do bodily injury to another; or",
              "(b) intentionally, knowingly, or recklessly causes bodily injury to another.",
              "(2) Assault is a class B misdemeanor.",
              "(3) Assault is a class A misdemeanor if:",
              "(a) the person causes substantial bodily injury to another; or",
              "(b) the victim is pregnant and the person knows of the pregnancy.",
              "(4) It is not a defense to assault that the accused caused serious bodily injury to another.",
            ],
          },
          {
            number: "90-5-103",
            heading: "Aggravated assault",
            body: [
              "(1) A person commits aggravated assault if the person commits assault as described in Section 90-5-102 and:",
              "(a) uses a dangerous weapon; or",
              "(b) uses other means or force likely to produce death or serious bodily injury.",
              "(2) Aggravated assault is a third degree felony, except that it is a second degree felony if it results in serious bodily injury.",
            ],
          },
          {
            number: "90-5-104",
            heading: "Domestic battery -- Penalties",
            body: [
              "(1) A person commits domestic battery if the person intentionally or knowingly uses unlawful physical force against a cohabitant and:",
              "(a) causes bodily injury to the cohabitant; or",
              "(b) impedes the breathing or blood circulation of the cohabitant by applying pressure to the neck or obstructing the nose or mouth.",
              "(2) Domestic battery under Subsection (1)(a) is a class A misdemeanor, except that it is a third degree felony if the person has been convicted of domestic battery within the previous 10 years.",
              "(3) Domestic battery under Subsection (1)(b) is a third degree felony.",
              "(4) If a child who can see or hear the offense is present, the court shall consider that fact at sentencing, and the arresting officer shall record the name and age of each child in the report.",
            ],
          },
        ],
      },
      {
        name: "Part 2 Stalking",
        sections: [
          {
            number: "90-5-201",
            heading: "Stalking",
            body: [
              "(1) As used in this section, \"course of conduct\" means two or more acts directed at a specific person.",
              "(2) A person commits stalking if the person intentionally or knowingly engages in a course of conduct directed at a specific person and knows or should know that the course of conduct would cause a reasonable person to fear for the person's own safety or the safety of a third person.",
              "(3) Stalking is a class A misdemeanor, except that it is a third degree felony if the person violates a protective order while committing it.",
            ],
          },
        ],
      },
    ],
  },
  {
    name: "CHAPTER 6 OFFENSES AGAINST PROPERTY",
    parts: [
      {
        name: null,
        sections: [
          {
            number: "90-6-101",
            heading: "Theft",
            body: [
              "(1) A person commits theft if the person obtains or exercises unauthorized control over the property of another with a purpose to deprive the owner of it.",
              "(2) Theft is:",
              "(a) a class B misdemeanor if the value of the property is less than $500;",
              "(b) a class A misdemeanor if the value is $500 or more but less than $1,500;",
              "(c) a third degree felony if the value is $1,500 or more but less than $5,000; and",
              "(d) a second degree felony if the value is $5,000 or more, or the property is a firearm or an operable motor vehicle.",
            ],
          },
          {
            number: "90-6-102",
            heading: "Criminal trespass",
            body: [
              "(1) A person commits criminal trespass if the person enters or remains unlawfully on property and:",
              "(a) intends to cause annoyance or injury to any person or damage to any property; or",
              "(b) has received notice against entering by personal communication from the owner, by fencing, or by posted signs.",
              "(2) Criminal trespass is a class B misdemeanor, or a class A misdemeanor if committed in a dwelling.",
            ],
          },
        ],
      },
    ],
  },
  {
    name: "CHAPTER 7 ARREST AND INVESTIGATION",
    parts: [
      {
        name: null,
        sections: [
          {
            number: "90-7-101",
            heading: "Arrest without a warrant",
            body: [
              "A peace officer may arrest a person without a warrant when:",
              "(1) a public offense is committed or attempted in the officer's presence;",
              "(2) the officer has reasonable cause to believe the person has committed a felony; or",
              "(3) the officer has reasonable cause to believe the person has committed a misdemeanor and may flee, destroy evidence, or injure another person if not immediately arrested.",
            ],
          },
          {
            number: "90-7-102",
            heading: "Domestic violence -- Duty to arrest -- Predominant aggressor",
            body: [
              "(1) A peace officer who responds to a domestic violence call and has probable cause to believe that domestic battery has been committed shall arrest the person suspected of the offense or issue a citation, unless there is a substantial likelihood of continued violence or the victim has been injured, in which case the officer shall arrest.",
              "(2) If the officer receives complaints of domestic battery from two or more opposing persons, the officer shall evaluate each complaint separately to determine who was the predominant aggressor, considering:",
              "(a) any prior complaints of domestic violence;",
              "(b) the relative severity of the injuries inflicted on each person;",
              "(c) the likelihood of future injury to each person; and",
              "(d) whether one of the persons acted in self defense.",
              "(3) If the officer determines that one person was the predominant aggressor, the officer need not arrest the other person.",
              "(4) The officer shall give the victim written notice of the victim's rights and of available services.",
            ],
          },
          {
            number: "90-7-103",
            heading: "Investigative stop",
            body: [
              "(1) A peace officer may stop a person in a public place when the officer has a reasonable suspicion to believe the person has committed, is committing, or is attempting to commit a public offense, and may demand the person's name, address, date of birth, and an explanation of the person's actions.",
              "(2) An officer who has stopped a person under Subsection (1) may frisk the person for a dangerous weapon if the officer reasonably believes the officer or any other person is in danger.",
              "(3) If the officer finds a dangerous weapon or evidence of a crime, the officer may keep it until the questioning is complete, and shall then return it if lawfully possessed or arrest the person.",
            ],
          },
          {
            number: "90-7-104",
            heading: "Storage of vehicles -- Inventory",
            body: [
              "(1) A peace officer may cause a vehicle to be stored when its driver is arrested, when it is evidence of an offense, or when it creates a hazard to traffic.",
              "(2) Before a stored vehicle is released to a tow operator, the officer shall prepare a written inventory of its contents on a form approved by the officer's agency.",
              "(3) An inventory under this section is made to protect property and the agency, and may not be used as a pretext to search for evidence.",
            ],
          },
        ],
      },
    ],
  },
];

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

type Line = { text: string; font: PDFFont; size: number; indent: number; before: number };

const doc = await PDFDocument.create();
doc.setTitle("Sample Criminal Code (fictional)");
const font = await doc.embedFont(StandardFonts.TimesRoman);
const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
const ink = rgb(0.1, 0.1, 0.1);

const lines: (Line | "page")[] = [];
const add = (text: string, opts: Partial<Omit<Line, "text">> = {}) => {
  const o = { font, size: 11, indent: 0, before: 3, ...opts };
  wrap(text, o.font, o.size, W - 2 * M - o.indent).forEach((t, i) => lines.push({ text: t, ...o, before: i ? 0 : o.before }));
};

add("TITLE 90 SAMPLE CRIMINAL CODE", { font: bold, size: 14 });
add("Contents", { font: bold, before: 14 });
for (const c of CHAPTERS) {
  for (const s of c.parts.flatMap((p) => p.sections)) add(`${s.number}. ${s.heading} ........ ${CHAPTERS.indexOf(c) + 2}`, { size: 10 });
}
for (const c of CHAPTERS) {
  lines.push("page");
  add(c.name, { font: bold, size: 13 });
  for (const p of c.parts) {
    if (p.name) add(p.name, { font: bold, size: 12, before: 10 });
    for (const s of p.sections) {
      add(`${s.number}. ${s.heading}.`, { font: bold, before: 10 });
      for (const b of s.body) add(b, { indent: /^\([a-z]\)/.test(b) ? 36 : /^\(\d/.test(b) ? 18 : 0 });
    }
  }
}

const pages: PDFPage[] = [];
let y = 0;
const newPage = () => {
  pages.push(doc.addPage([W, H]));
  y = H - 80;
};
newPage();
for (const l of lines) {
  if (l === "page") {
    newPage();
    continue;
  }
  if (y - l.before < 70) newPage();
  y -= l.before;
  pages.at(-1)!.drawText(l.text, { x: M + l.indent, y, size: l.size, font: l.font, color: ink });
  y -= l.size + 4;
}
pages.forEach((page, i) => {
  page.drawText("Sample Criminal Code (fictional, for training only)", { x: M, y: H - 40, size: 8, font, color: ink });
  page.drawText(`Page ${i + 1} of ${pages.length}`, { x: W / 2 - 25, y: 30, size: 8, font, color: ink });
});

mkdirSync("fixtures/law", { recursive: true });
writeFileSync("fixtures/law/sample-criminal-code.pdf", await doc.save());
console.log(`Wrote fixtures/law/sample-criminal-code.pdf (${pages.length} pages)`);
