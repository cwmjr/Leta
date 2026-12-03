// Groups a code's sections under their titles, chapters and parts for browsing. Pure.

import type { SectionListing } from "./types";

export type OutlineNode = { key: string; label: string; children: OutlineNode[]; sections: SectionListing[]; total: number };

/** Builds the tree in the order the sections come in. Sections without a heading path sit at the root. */
export function buildOutline(sections: SectionListing[]): OutlineNode {
  const root: OutlineNode = { key: "", label: "", children: [], sections: [], total: 0 };
  const index = new Map<string, OutlineNode>();
  for (const section of sections) {
    let node = root;
    node.total++;
    let key = "";
    for (const label of section.path) {
      key += `\n${label}`;
      let child = index.get(key);
      if (!child) {
        child = { key, label, children: [], sections: [], total: 0 };
        index.set(key, child);
        node.children.push(child);
      }
      child.total++;
      node = child;
    }
    node.sections.push(section);
  }
  return root;
}

export function sectionsUnder(node: OutlineNode): SectionListing[] {
  return [...node.sections, ...node.children.flatMap(sectionsUnder)];
}

/** Sections whose number, heading or place in the code contains every word typed. */
export function filterSections(sections: SectionListing[], query: string): SectionListing[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return sections;
  return sections.filter((s) => {
    const text = `${s.citation} ${s.heading} ${s.path.join(" ")}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
