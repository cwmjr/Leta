// Report types an agency can start from. They're ordinary practice, not any agency's policy, so whoever uses one is told
// to check it against their own manual. A scenario keeps its own copy of what it uses.

import { PLAIN_REPORT, type ReportCriterion, type ReportSection } from "./content";

export type ReportTemplate = { id: string; name: string; description: string; sections: ReportSection[]; criteria: ReportCriterion[] };

const section = (id: string, title: string, guidance: string, required = true): ReportSection => ({ id, title, guidance, required });
const criterion = (id: string, title: string, points: number, description: string): ReportCriterion => ({ id, title, points, description });

const FACTS = criterion("facts", "Complete and accurate", 10, "Includes every fact that matters, with times and who said what, and nothing that isn't in the scenario.");
const WRITING = criterion("writing", "Clear and professional", 5, "First person, past tense, in order, with plain words and correct grammar.");
const CONCLUSIONS = criterion("observed", "Facts, not conclusions", 10, "Describes what the officer saw, heard and smelled instead of labels such as furtive, hostile or intoxicated.");

export const REPORT_TEMPLATES: ReportTemplate[] = [
  { id: "plain", name: "Plain narrative", description: "", ...PLAIN_REPORT },
  {
    id: "incident",
    name: "Incident report",
    description: "Any call that has to be documented, whether or not there was an arrest.",
    sections: [
      section("synopsis", "Synopsis", "Two or three sentences: what was reported, what you found and how it ended."),
      section("people", "People involved", "Victims, witnesses and suspects, with how each is connected."),
      section("narrative", "Narrative", "What happened from dispatch to clearing the call, in order, with times."),
      section("evidence", "Evidence and property", "What you photographed, collected or released, and where it is now. Say so if there was none.", false),
      section("follow-up", "Follow-up", "What's still to be done, and by whom.", false),
    ],
    criteria: [FACTS, CONCLUSIONS, criterion("policy", "Follows policy", 10, "Documents what agency policy requires for this kind of call."), WRITING],
  },
  {
    id: "arrest",
    name: "Arrest report",
    description: "Every custodial arrest.",
    sections: [
      section("charges", "Charges", "Each offense, with its degree."),
      section("stop", "Contact and detention", "Why you made contact, and what gave you reasonable suspicion to hold the person."),
      section("cause", "Probable cause", "The facts that meet each element of each offense."),
      section("arrest-facts", "Arrest", "How and when the arrest was made, searches and what was found, force if any, and injuries or medical care."),
      section("statements", "Statements", "What was said, by whom, and whether it was before or after Miranda.", false),
      section("custody", "Transport and booking", "Where the person was taken, by whom, and what happened to their property or vehicle."),
    ],
    criteria: [
      criterion("elements", "Every element is supported", 15, "Ties specific facts to each element of each offense charged."),
      criterion("authority", "Justifies the stop, arrest and searches", 10, "Gives the facts behind each one, as they were known at the time."),
      FACTS,
      criterion("policy", "Follows policy", 5, "Documents notices, property, vehicles and medical care as policy requires."),
      WRITING,
    ],
  },
  {
    id: "supplemental",
    name: "Supplemental report",
    description: "What an officer adds to someone else's report, or to their own after it was approved.",
    sections: [
      section("role", "Your part", "When and why you were involved, and the report this adds to."),
      section("narrative", "What you did and saw", "Only what you did, saw and heard yourself, in order."),
      section("evidence", "Evidence", "What you handled, and who you gave it to.", false),
    ],
    criteria: [FACTS, criterion("first-hand", "Stays with first-hand knowledge", 10, "Says where anything second-hand comes from, and doesn't repeat the main report."), WRITING],
  },
  {
    id: "force",
    name: "Use of force report",
    description: "Any force your policy says must be reported.",
    sections: [
      section("before", "Before force was used", "What you knew, what you saw and what you said. Include warnings and attempts to calm things down."),
      section("force-used", "Force used", "Each use of force in order: what the person did, what you did in response, and the effect."),
      section("after", "After force was used", "Injuries, medical care, photographs, witnesses and who you notified, with times."),
    ],
    criteria: [
      criterion("reasonable", "Shows why each use of force was reasonable", 15, "For every use: how serious the crime was, the threat, and whether the person resisted or fled, as it looked then."),
      CONCLUSIONS,
      criterion("after-care", "Covers what came after", 10, "Medical care, notices, photographs and witnesses as policy requires, with times."),
      WRITING,
    ],
  },
  {
    id: "dui",
    name: "DUI report",
    description: "Every arrest for driving under the influence.",
    sections: [
      section("driving", "Driving", "What you saw of the driving, or how you know who drove and when."),
      section("contact", "Contact with the driver", "What you saw, heard and smelled, and what the driver said."),
      section("field-tests", "Field sobriety tests", "Each test, how you explained it, where it was done, and each clue you saw."),
      section("arrest-facts", "Arrest and chemical test", "When and why you arrested, the advisements you read, and the test offered and its result."),
      section("vehicle", "Vehicle and passengers", "What happened to both.", false),
    ],
    criteria: [
      criterion("driver", "Shows who was driving, and when", 5, "Gives the facts that put this person behind the wheel."),
      criterion("impaired", "Shows impairment", 15, "Specific observations from each stage, not just the word intoxicated."),
      criterion("tests", "Documents the tests properly", 10, "Instructions, conditions and clues for each field test, and the advisements before the chemical test."),
      FACTS,
      WRITING,
    ],
  },
  {
    id: "search-warrant",
    name: "Search warrant affidavit",
    description: "The sworn statement that asks a judge for a warrant to search a place, vehicle, device or person.",
    sections: [
      section("affiant", "About you", "Your name, agency, training and experience, as far as they matter to what you conclude here."),
      section("place", "Place to be searched", "Described so that an officer who has never been there couldn't search the wrong one: address, color, type, where it stands, and the parts you want to search."),
      section("items", "Things to be seized", "Each thing you're looking for, as exactly as you can. Nothing broader than your facts support."),
      section("offense", "Offense", "The crime these things are evidence of, with its statute."),
      section("cause", "Probable cause", "Everything the judge needs to know, in order, with dates. Who told you what, how they know, why they can be believed, and what you checked yourself."),
      section("nexus", "Why they're there now", "The facts that tie those things to this place, and why they should still be there."),
      section("conditions", "Time and manner", "Only if you're asking for it: the facts that justify a search at night or without knocking.", false),
    ],
    criteria: [
      criterion("cause-points", "Probable cause within the four corners", 20, "A judge who knows nothing else could find a fair probability that the things are there. Nothing important is left out or assumed."),
      criterion("nexus-points", "Ties the things to the place", 10, "Gives facts, not habits or hunches, for why they're there, and recent enough that they still would be."),
      criterion("particular", "Particular place and things", 10, "Nobody could search the wrong place, and nothing in the list is broader than the facts allow."),
      criterion("reliable", "Shows why sources can be believed", 10, "How each person knows what they said, their track record or reason to be truthful, and what was checked independently."),
      criterion("candid", "Truthful and complete", 10, "Includes facts that cut the other way, keeps what was seen apart from what's inferred, and adds nothing that isn't in the scenario."),
      criterion("writing", "Clear to a judge", 5, "In order, in plain words, without jargon or boilerplate that says nothing about this case."),
    ],
  },
  {
    id: "arrest-warrant",
    name: "Arrest warrant affidavit",
    description: "The sworn statement that asks a judge for a warrant to arrest someone.",
    sections: [
      section("affiant", "About you", "Your name, agency, and the training and experience that matter here."),
      section("person", "Person to be arrested", "Full name, date of birth and description, and how you know this is who did it."),
      section("offense", "Offense", "Each offense with its statute and degree, and when and where it happened."),
      section("cause", "Probable cause", "The facts that meet each element, in order, with dates and where each fact comes from."),
    ],
    criteria: [
      criterion("elements", "Every element is supported", 20, "Ties specific facts to each element of each offense."),
      criterion("identity", "Shows it's this person", 10, "Gives the facts behind the identification, and how sure they are."),
      criterion("reliable", "Shows why sources can be believed", 10, "How each person knows what they said, and what was checked independently."),
      criterion("candid", "Truthful and complete", 10, "Includes facts that cut the other way, and adds nothing that isn't in the scenario."),
      criterion("writing", "Clear to a judge", 5, "In order, in plain words, without jargon or boilerplate."),
    ],
  },
];
