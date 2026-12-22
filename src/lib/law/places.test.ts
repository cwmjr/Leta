import { describe, expect, it } from "vitest";
import { placeKey, placeName, reaches, type LawPlace } from "./places";

const law = (level: LawPlace["level"], jurisdiction: string, county = "", city = ""): LawPlace => ({ level, jurisdiction, county, city });
const police = { state: "LA", county: "East Baton Rouge Parish", city: "Baton Rouge" };
const sheriff = { state: "LA", county: "east baton rouge", city: "" };
const cityLaw = law("municipal", "LA", "East Baton Rouge", "Baton Rouge");

describe("placeKey", () => {
  it.each([["East Baton Rouge Parish", "east baton rouge"], ["City of  Baton Rouge", "baton rouge"], ["Salt Lake County", "salt lake"], ["Kansas City", "kansas city"], ["", ""]])("%s", (a, b) => expect(placeKey(a)).toBe(b));
});

describe("reaches", () => {
  it("gives everyone in the state its code, and everyone federal law", () => {
    expect(reaches(law("state", "LA"), police)).toBe(true);
    expect(reaches(law("state", "UT"), police)).toBe(false);
    expect(reaches(law("federal", "US"), { state: null, county: "", city: "" })).toBe(true);
  });
  it("gives a city's law to that city and to agencies serving the whole parish", () => {
    expect(reaches(cityLaw, police)).toBe(true);
    expect(reaches(cityLaw, sheriff)).toBe(true);
    expect(reaches(cityLaw, { ...police, city: "Baker" })).toBe(false);
    expect(reaches(cityLaw, { ...police, state: "MS" })).toBe(false);
    expect(reaches(cityLaw, { state: "LA", county: "", city: "" })).toBe(false);
  });
  it("gives parish law to every agency in the parish", () => {
    expect(reaches(law("county", "LA", "East Baton Rouge"), { ...police, city: "Baker" })).toBe(true);
    expect(reaches(law("county", "LA", "Orleans"), police)).toBe(false);
  });
});

it("names a place", () => {
  expect(placeName({ jurisdiction: "LA", county: "East Baton Rouge", city: "Baton Rouge" })).toBe("Baton Rouge, Louisiana");
  expect(placeName({ jurisdiction: "US" })).toBe("Federal");
});
