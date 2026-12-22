// Which shared law reaches which agency. Pure. The database has the same rules for search (private.law_reaches in
// migration 20261222000200_law_bank_places.sql): change them together.

import type { Agency } from "@/lib/types";
import { jurisdictionName, type LawSource } from "./types";

export type AgencyPlace = Pick<Agency, "state" | "county" | "city">;
export type LawPlace = Pick<LawSource, "level" | "jurisdiction" | "county" | "city">;

/** "East Baton Rouge Parish" and "east baton rouge" are the same place, as are "City of Baton Rouge" and "Baton Rouge". */
export const placeKey = (name: string) =>
  name
    .replace(/\s+/g, " ")
    .replace(/^ ?(?:city|town|village) of /i, "")
    .replace(/ (?:parish|county|borough) ?$/i, "")
    .trim()
    .toLowerCase();

/** A city's law reaches that city's agencies, and those serving its whole county; county law, everyone in the county. */
export function reaches(law: LawPlace, agency: AgencyPlace): boolean {
  if (law.jurisdiction !== "US" && law.jurisdiction !== agency.state) return false;
  const county = placeKey(law.county);
  const sameCounty = county !== "" && county === placeKey(agency.county);
  if (law.level === "county") return sameCounty;
  if (law.level !== "municipal") return true;
  const city = placeKey(law.city);
  return city !== "" && (city === placeKey(agency.city) || (placeKey(agency.city) === "" && sameCounty));
}

/** "Baton Rouge, Louisiana", "Louisiana", or "Federal". */
export function placeName(p: { jurisdiction: string | null; county?: string; city?: string }): string {
  const local = p.city || p.county;
  const state = p.jurisdiction ? jurisdictionName(p.jurisdiction) : "";
  return [local, state].filter(Boolean).join(", ");
}
