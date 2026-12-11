// A module any agency can start from on day one: the basics of report writing, which hold in every state. It cites
// no statute and no agency's policy, so nothing in it has to be swapped out first; an agency reads it against its own
// report-writing rules, changes what it does differently, and publishes it. Pure content, checked by its tests.

import type { Block, LessonContent, LessonKeys } from "./blocks";

export type StarterLesson = { title: string; summary: string; brief: string; content: LessonContent };
export type StarterModule = { key: string; title: string; description: string; lessons: StarterLesson[] };

/** Left on each lesson for whoever reviews it, like the AI writer's notes. */
export const STARTER_NOTES = [
  "A starter lesson from Elassan, written for any agency: it cites no state law and no agency's policy.",
  "Read it against your own report-writing policy before publishing, and change what your agency does differently, such as how times and names are written. Publishing checks it against your documents too.",
];

const lesson = (title: string, summary: string, brief: string, blocks: Block[], keys: LessonKeys): StarterLesson => ({ title, summary, brief, content: { blocks, keys } });

// ---------------------------------------------------------------------------------------------
// 1. Who reads a report
// ---------------------------------------------------------------------------------------------
const whoReads = lesson(
  "Who Reads Your Report",
  "Why a report has to make sense to people who weren't there, months after you wrote it.",
  "Who reads a report and when; that it's often the only record; what a good report is.",
  [
    {
      id: "rw1-readers",
      type: "text",
      title: "Your Report Speaks for You",
      body: [
        "You write a report once. Many people read it, often long after the call, and none of them were there:",
        "",
        "- **Your supervisor**, who checks it the same day.",
        "- **Detectives**, who pick up where you left off.",
        "- **The prosecutor**, who decides from it whether there's a case.",
        "- **The defense attorney**, who reads it looking for gaps and contradictions.",
        "- **A judge or jury**, if the case goes that far.",
        "- **You**, months later, preparing to testify about a call you no longer remember well.",
        "",
        "Your report is often the only full record of what happened. If something isn't in it, a reader can't know it happened, and if you bring it up for the first time on the stand, it can look as if you made it up.",
      ].join("\n"),
    },
    {
      id: "rw1-good",
      type: "text",
      title: "What a Good Report Is",
      body: [
        "A good report is:",
        "",
        "- **Accurate.** Names, times, places and numbers are right, and nothing is guessed at.",
        "- **Complete.** Someone who wasn't there can tell what happened, who did what, and what you did about it.",
        "- **Objective.** It describes what you saw, heard and did, and leaves the conclusions to the facts.",
        "- **Clear.** It's written in plain words, in the order things happened.",
        "- **Concise.** Everything that matters is there, and nothing that doesn't.",
        "",
        "The rest of this module takes these one at a time.",
      ].join("\n"),
    },
    {
      id: "rw1-check",
      type: "knowledge_check",
      title: "Check Yourself",
      questions: [
        {
          id: "rw1-q-trial",
          prompt: "A case you handled goes to trial eight months later. What will you most rely on to remember the details?",
          kind: "single",
          choices: [
            { id: "rw1-c-memory", text: "Your memory of the call" },
            { id: "rw1-c-report", text: "Your report" },
            { id: "rw1-c-partner", text: "What another officer remembers" },
            { id: "rw1-c-photo", text: "The booking photo" },
          ],
        },
        {
          id: "rw1-q-who",
          prompt: "Who may read your report? Choose all that apply.",
          kind: "multiple",
          choices: [
            { id: "rw1-c-pros", text: "The prosecutor" },
            { id: "rw1-c-def", text: "The defense attorney" },
            { id: "rw1-c-judge", text: "A judge" },
            { id: "rw1-c-sup", text: "Your supervisor" },
            { id: "rw1-c-none", text: "Nobody outside your agency" },
          ],
        },
        {
          id: "rw1-q-left",
          prompt: "You remember a detail clearly, but it isn't in your report. What's the risk if you bring it up when you testify?",
          kind: "single",
          choices: [
            { id: "rw1-c-norisk", text: "None: you can add details when you testify" },
            { id: "rw1-c-invent", text: "It can look invented or exaggerated, since it wasn't written down" },
            { id: "rw1-c-reject", text: "The court will refuse to hear the case" },
            { id: "rw1-c-only", text: "Only your supervisor will notice" },
          ],
        },
      ],
    },
  ],
  {
    "rw1-check": {
      type: "knowledge_check",
      answers: {
        "rw1-q-trial": { correct: ["rw1-c-report"], explanation: "Memory fades and blends with other calls. Your report is the record you, and everyone else, will rely on." },
        "rw1-q-who": { correct: ["rw1-c-pros", "rw1-c-def", "rw1-c-judge", "rw1-c-sup"], explanation: "All of them. Write every report as if the defense attorney will read it closely, because they will." },
        "rw1-q-left": { correct: ["rw1-c-invent"], explanation: "A defense attorney can fairly ask why something that important wasn't written down. Put it in the report." },
      },
    },
  },
);

// ---------------------------------------------------------------------------------------------
// 2. Facts, not conclusions
// ---------------------------------------------------------------------------------------------
const example = [
  "On Friday at about 2215 hours, I was dispatched to the Quick Stop at 400 Main Street for a disturbance. When I arrived, I saw a man, later identified as Daniel Reyes, standing at the counter.",
  "",
  'Reyes was yelling at the clerk, "Give me my money back or I\'ll take it." His face was red, and he was pointing his finger about a foot from the clerk\'s face.',
  "",
  "When I stood next to Reyes, I smelled an odor of an alcoholic beverage on his breath. His speech was slurred, and he swayed from side to side while he stood.",
].join("\n");

const flawedFacts = [
  "You were called to a dispute in a parking lot. You saw Jordan Lee shout at Chris Ward, then shove Ward with both hands. Ward fell back against a parked car.",
  "",
  'Lee told you, "He dented my car door, so I pushed him." Ward had a scrape on his left elbow.',
].join("\n");

const factsNotConclusions = lesson(
  "Facts, Not Conclusions",
  "Write what you saw, heard and did, so the reader reaches the conclusion.",
  "The difference between an observation and a conclusion; quoting people; saying how you know something.",
  [
    {
      id: "rw2-facts",
      type: "text",
      title: "Show It, Don't Label It",
      body: [
        "A conclusion tells the reader what to think. An observation shows them what you saw, heard, smelled or did, so they can reach the conclusion themselves. Readers trust observations, and a defense attorney can't argue with them as easily.",
        "",
        "| Instead of the conclusion | Write what you observed |",
        "| --- | --- |",
        '| He was drunk. | I smelled an alcoholic beverage on his breath. His speech was slurred, and he swayed while he stood. |',
        '| She was aggressive. | She clenched her fists, stepped toward me, and yelled, "Get away from my car." |',
        "| He seemed nervous. | His hands shook, and he looked back at the car four times while we talked. |",
        "| The victim was hurt. | Ward had a scrape about two inches long on his left elbow. |",
        "",
        "Three more habits keep a report factual:",
        "",
        "- **Quote people exactly** when their words matter, in quotation marks, and say who said them.",
        "- **Say how you know something.** Did you see it, or did someone tell you? \"Torres told me she saw him take it\" is not the same as \"He took it.\"",
        "- **Give the facts before an opinion.** When your opinion matters, such as whether someone seemed impaired, write what you observed first, then the opinion, clearly as yours.",
      ].join("\n"),
    },
    {
      id: "rw2-example",
      type: "worked_example",
      title: "A Factual Narrative",
      intro: "Read this passage, then open the notes to see what makes it work.",
      text: example,
      notes: [
        { id: "rw2-n-name", quote: "later identified as Daniel Reyes", note: "Says how the officer knew his name: it was learned later, not known on arrival." },
        { id: "rw2-n-quote", quote: '"Give me my money back or I\'ll take it."', note: "His exact words, in quotation marks. The reader can judge for themselves whether it was a threat." },
        { id: "rw2-n-finger", quote: "pointing his finger about a foot from the clerk's face", note: "Shows what \"aggressive\" looked like, so nobody has to take the officer's word for it." },
        { id: "rw2-n-odor", quote: "I smelled an odor of an alcoholic beverage on his breath", note: "An observation, by a named sense, instead of the conclusion \"he was drunk.\"" },
      ],
    },
    {
      id: "rw2-fix",
      type: "fix_it",
      title: "Fix the Report",
      instructions: "This report labels instead of describing, and leaves out what matters. Rewrite it from the facts so a reader can see what happened.",
      facts: flawedFacts,
      flawed: "Upon arrival, I observed the suspect acting aggressively toward the victim. The suspect assaulted the victim, who was injured. The suspect was obviously angry about his vehicle. The victim appeared to be fine.",
    },
    {
      id: "rw2-check",
      type: "knowledge_check",
      title: "Check Yourself",
      questions: [
        {
          id: "rw2-q-obs",
          prompt: "Which of these is an observation rather than a conclusion?",
          kind: "single",
          choices: [
            { id: "rw2-c-intox", text: "The driver was intoxicated." },
            { id: "rw2-c-eyes", text: "The driver's eyes were red and watery, and he slurred his words." },
            { id: "rw2-c-uncoop", text: "She was being uncooperative." },
            { id: "rw2-c-chaos", text: "The scene was chaotic." },
          ],
        },
        {
          id: "rw2-q-concl",
          prompt: "Which of these are conclusions? Choose all that apply.",
          kind: "multiple",
          choices: [
            { id: "rw2-c-hostile", text: "He was hostile." },
            { id: "rw2-c-lying", text: "She was lying about where she'd been." },
            { id: "rw2-c-said", text: "He said, \"I wasn't driving.\"" },
            { id: "rw2-c-bumper", text: "The front bumper was pushed in about six inches." },
          ],
        },
      ],
    },
  ],
  {
    "rw2-fix": {
      type: "fix_it",
      issues: [
        { id: "rw2-i-aggr", quote: "acting aggressively", problem: "A conclusion. The reader can't see what Lee actually did.", fix: "Say what you saw: Lee shouted at Ward, then shoved him with both hands." },
        { id: "rw2-i-assault", quote: "assaulted the victim", problem: "A legal conclusion. Whether it was an assault is for the facts to show.", fix: "Describe the act: the shove, and Ward falling back against a parked car." },
        { id: "rw2-i-angry", quote: "was obviously angry about his vehicle", problem: "Guesses at what Lee felt, when he told you why he did it.", fix: 'Quote him: "He dented my car door, so I pushed him."' },
        { id: "rw2-i-fine", quote: "appeared to be fine", problem: "Contradicts \"injured\" and leaves out the injury.", fix: "Describe the injury: a scrape on Ward's left elbow." },
        { id: "rw2-i-labels", quote: "the suspect", problem: "Labels instead of names. Once you know who people are, use their names.", fix: "Call them Lee and Ward." },
      ],
      corrected: 'When I arrived, I saw Jordan Lee shouting at Chris Ward. Lee then shoved Ward with both hands, and Ward fell back against a parked car. Lee told me, "He dented my car door, so I pushed him." Ward had a scrape on his left elbow.',
    },
    "rw2-check": {
      type: "knowledge_check",
      answers: {
        "rw2-q-obs": { correct: ["rw2-c-eyes"], explanation: "Red, watery eyes and slurred words are things you saw and heard. \"Intoxicated,\" \"uncooperative\" and \"chaotic\" are conclusions the reader has to take on trust." },
        "rw2-q-concl": { correct: ["rw2-c-hostile", "rw2-c-lying"], explanation: "\"Hostile\" and \"lying\" are judgments. A quotation and a measured description are facts the reader can weigh." },
      },
    },
  },
);

// ---------------------------------------------------------------------------------------------
// 3. Clear and in order
// ---------------------------------------------------------------------------------------------
const clearInOrder = lesson(
  "Clear, in Order, and in Plain Words",
  "First person, active voice, plain words, and the order things happened.",
  "First person and active voice; chronological order with times; plain words instead of jargon; names instead of labels.",
  [
    {
      id: "rw3-style",
      type: "text",
      title: "Write It the Way You'd Tell It",
      body: [
        "A clear report reads the way you'd explain the call to someone who wasn't there:",
        "",
        "- **In the first person.** \"I saw,\" not \"this officer observed\" or \"the undersigned.\"",
        "- **In the active voice.** \"Ruiz told me,\" not \"it was stated by Ruiz.\" The active voice says who did what.",
        "- **In the past tense,** since it has already happened.",
        "- **In the order it happened.** Start with how you came to be there, and give times as you go.",
        "- **In plain words.** \"Got out of the car,\" not \"exited the vehicle.\" \"Went,\" not \"proceeded.\"",
        "- **With names.** Once you know who someone is, use their name, not \"Driver 1\" or \"the R/P.\" Spell out an abbreviation the first time you use it, if you need it at all.",
        "",
        "Short sentences and short paragraphs help: one idea to a sentence, one part of the call to a paragraph. Follow your agency's own style for times, dates and names.",
      ].join("\n"),
    },
    {
      id: "rw3-fix",
      type: "fix_it",
      title: "Fix the Report",
      instructions: "This report is out of order, in the passive voice, and full of jargon. Rewrite it from the facts.",
      facts: [
        "At about 0905 hours you were dispatched to a crash at Oak and 3rd. When you arrived you saw damage to the front of Tom Park's car and to the driver's side of Ana Ruiz's car.",
        "",
        "Ruiz told you Park ran the red light. Park told you his light was yellow. A witness, Leo Grant, told you Park's light was red.",
      ].join("\n"),
      flawed: "It was stated by Driver 2 that his light was yellow. Upon arrival, the undersigned observed damage to both vehicles. This officer was dispatched to the intersection of Oak and 3rd at approximately 0905 hours. A witness advised that the light was red. Driver 1 advised that Driver 2 ran the light.",
    },
    {
      id: "rw3-check",
      type: "knowledge_check",
      title: "Check Yourself",
      questions: [
        {
          id: "rw3-q-order",
          prompt: "Put these sentences in the order they belong in the report.",
          kind: "order",
          choices: [
            { id: "rw3-c-photo", text: "I photographed the pry marks and the door." },
            { id: "rw3-c-met", text: "When I arrived at 1418 hours, I met the caller, Maria Chen, on the front porch." },
            { id: "rw3-c-marks", text: "I looked at the back door and saw pry marks on the frame near the lock." },
            { id: "rw3-c-disp", text: "At 1410 hours, I was dispatched to 22 Elm Street for a report of a break-in." },
            { id: "rw3-c-told", text: "Chen told me she came home and found her back door open." },
          ],
        },
        {
          id: "rw3-q-active",
          prompt: "Which sentence is in the active voice?",
          kind: "single",
          choices: [
            { id: "rw3-c-pass1", text: "The door was found open by Chen." },
            { id: "rw3-c-act", text: "Chen found the door open." },
            { id: "rw3-c-pass2", text: "It was observed that the door was open." },
            { id: "rw3-c-pass3", text: "The door had been found to be open." },
          ],
        },
        {
          id: "rw3-q-plain",
          prompt: "Which is the clearest way to write it?",
          kind: "single",
          choices: [
            { id: "rw3-c-under", text: "The undersigned proceeded to exit the patrol vehicle." },
            { id: "rw3-c-plain", text: "I got out of my patrol car." },
            { id: "rw3-c-this", text: "This officer exited the vehicle." },
            { id: "rw3-c-unit", text: "R/O exited unit." },
          ],
        },
      ],
    },
  ],
  {
    "rw3-fix": {
      type: "fix_it",
      issues: [
        { id: "rw3-i-order", quote: "This officer was dispatched to the intersection of Oak and 3rd at approximately 0905 hours.", problem: "Out of order: the dispatch is the third sentence, but it happened first.", fix: "Start with the dispatch, then tell the rest in the order it happened." },
        { id: "rw3-i-passive", quote: "It was stated by Driver 2", problem: "The passive voice hides who said it, and \"Driver 2\" is a label, not a name.", fix: "Tom Park told me his light was yellow." },
        { id: "rw3-i-under", quote: "the undersigned observed", problem: "Third person, and stiffer than it needs to be.", fix: "I saw." },
        { id: "rw3-i-damage", quote: "damage to both vehicles", problem: "Too vague: where was the damage on each car?", fix: "Damage to the front of Park's car and to the driver's side of Ruiz's car." },
        { id: "rw3-i-witness", quote: "A witness advised that the light was red.", problem: "Which witness, and which light?", fix: "A witness, Leo Grant, told me Park's light was red." },
        { id: "rw3-i-jargon", quote: "Driver 1 advised that Driver 2 ran the light.", problem: "Jargon and labels. \"Advised\" means told, and the drivers have names.", fix: "Ana Ruiz told me Park ran the red light." },
      ],
      corrected: "At about 0905 hours, I was dispatched to a crash at the intersection of Oak and 3rd. When I arrived, I saw damage to the front of a car driven by Tom Park and to the driver's side of a car driven by Ana Ruiz. Ruiz told me Park ran the red light. Park told me his light was yellow. A witness, Leo Grant, told me Park's light was red.",
    },
    "rw3-check": {
      type: "knowledge_check",
      answers: {
        "rw3-q-order": { correct: ["rw3-c-disp", "rw3-c-met", "rw3-c-told", "rw3-c-marks", "rw3-c-photo"], explanation: "Dispatch, arrival, what you were told, what you saw, then what you did about it: the order it happened." },
        "rw3-q-active": { correct: ["rw3-c-act"], explanation: "In the active voice the person who acted comes first: Chen found it. The others hide or delay who did it." },
        "rw3-q-plain": { correct: ["rw3-c-plain"], explanation: "First person and plain words. The others say the same thing in a way that's slower to read and harder to say out loud on the stand." },
      },
    },
  },
);

// ---------------------------------------------------------------------------------------------
// 4. Complete without padding
// ---------------------------------------------------------------------------------------------
const complete = lesson(
  "Complete Without Padding",
  "Everything a reader needs, and nothing they don't.",
  "Who, what, when, where, how and why; identifying people; statements; evidence; what you did and why, including what you didn't find; leaving out what doesn't matter.",
  [
    {
      id: "rw4-what",
      type: "text",
      title: "What a Complete Report Holds",
      body: [
        "Someone who wasn't there should be able to answer these from your report alone:",
        "",
        "- **Who** was involved, and how: each person's name and part in it, identified the way your agency requires.",
        "- **What** happened, as you saw it and as each person told it, with who said what.",
        "- **When** and **where**: times, and places precise enough to find again.",
        "- **How** you came to be there, and how events unfolded.",
        "- **What you did, and why.** Every action you took, and what you saw or were told that led you to it.",
        "- **What you found and what happened to it.** Each piece of evidence: what it was, where it was, who collected it, and where it went.",
        "",
        "Include what you looked for and didn't find, too. A search that turned up nothing is still something you did.",
      ].join("\n"),
    },
    {
      id: "rw4-padding",
      type: "text",
      title: "What to Leave Out",
      body: [
        "Complete doesn't mean long. Leave out:",
        "",
        "- **Opinions about people** that no fact supports.",
        "- **Filler**, like \"at this time,\" \"it should be noted that\" and \"for the purpose of.\"",
        "- **Boilerplate** copied from another report. If it didn't happen on this call, it doesn't go in this report.",
        "- **Details that change nothing**, like the weather on an indoor call.",
        "",
        "Before you hand it in, read it as the defense attorney would: is every claim backed by something you saw, heard or did, and would anything a reader needs be missing?",
      ].join("\n"),
    },
    {
      id: "rw4-check",
      type: "knowledge_check",
      title: "Check Yourself",
      questions: [
        {
          id: "rw4-q-tell",
          prompt: "A reader should be able to tell which of these from your report? Choose all that apply.",
          kind: "multiple",
          choices: [
            { id: "rw4-c-who", text: "Who was involved, and how" },
            { id: "rw4-c-said", text: "What each person said, and who said it" },
            { id: "rw4-c-did", text: "What you did, and why" },
            { id: "rw4-c-opinion", text: "What you think of the people involved" },
            { id: "rw4-c-evidence", text: "What evidence there was, and where it went" },
          ],
        },
        {
          id: "rw4-q-nothing",
          prompt: "You searched a car and found nothing. What goes in the report?",
          kind: "single",
          choices: [
            { id: "rw4-c-skip", text: "Nothing: only what you found matters" },
            { id: "rw4-c-write", text: "What you searched, why, and that you found nothing" },
            { id: "rw4-c-ask", text: "Only what a supervisor asks you to add" },
            { id: "rw4-c-complain", text: "Only if the driver complains" },
          ],
        },
        {
          id: "rw4-q-filler",
          prompt: "Which sentence says the same thing with nothing wasted?",
          kind: "single",
          choices: [
            { id: "rw4-c-f1", text: "At this time, it should be noted that the vehicle was locked." },
            { id: "rw4-c-f2", text: "The car was locked." },
            { id: "rw4-c-f3", text: "For the purpose of this report, the vehicle was found to be in a locked condition." },
            { id: "rw4-c-f4", text: "It was determined at that point in time that the vehicle had been locked." },
          ],
        },
      ],
    },
  ],
  {
    "rw4-check": {
      type: "knowledge_check",
      answers: {
        "rw4-q-tell": { correct: ["rw4-c-who", "rw4-c-said", "rw4-c-did", "rw4-c-evidence"], explanation: "A report records facts, statements, actions and evidence. Your opinion of the people involved isn't a fact, and a defense attorney will use it against you." },
        "rw4-q-nothing": { correct: ["rw4-c-write"], explanation: "A search is something you did, whatever it turned up. Leaving it out leaves a gap someone will ask about." },
        "rw4-q-filler": { correct: ["rw4-c-f2"], explanation: "Four words do it. The rest is filler that slows the reader down." },
      },
    },
  },
);

// ---------------------------------------------------------------------------------------------
// 5. Write one
// ---------------------------------------------------------------------------------------------
const practiceFacts = [
  "**Saturday, about 1630 hours.** You're dispatched to Valley Hardware, 1200 River Road, for a shoplifter being held by store staff.",
  "",
  "The store's loss-prevention officer, Kim Torres, meets you at the front door. She tells you she watched a man take a cordless drill off a shelf, put it inside his jacket, and walk past the registers and out the front door without paying. She stopped him on the sidewalk outside, and he came back into the store with her.",
  "",
  "In the store office you meet the man, who tells you his name is Ryan Ellis. The drill is on the desk; its price tag reads $129.99. Torres shows you the store's video, which shows a man taking the drill off a shelf, putting it inside his jacket, and walking past the registers and out the front door.",
  "",
  'You ask Ellis what happened. He says, "I was going to pay for it, I just forgot."',
  "",
  "You photograph the drill and its price tag. Torres gives you a copy of the video.",
].join("\n");

const writeOne = lesson(
  "Write One Yourself",
  "Put it together: a short narrative from a shoplifting call.",
  "A writing exercise on a simple shoplifting call, scored on order, voice, attribution, facts over conclusions, and evidence.",
  [
    {
      id: "rw5-before",
      type: "text",
      title: "Before You Start",
      body: [
        "Write the narrative the way the earlier lessons showed:",
        "",
        "1. Start with how you came to be there, and go in the order it happened.",
        "2. Write in the first person and the past tense, in plain words.",
        "3. Say who told you what. What Torres saw is her account, not something you saw.",
        "4. Quote what Ellis said, exactly.",
        "5. Describe; don't conclude. Don't write that Ellis stole the drill or that he was lying.",
        "6. Record the evidence and what happened to it.",
      ].join("\n"),
    },
    {
      id: "rw5-practice",
      type: "practice",
      title: "Write the Narrative",
      instructions: "Write the narrative of the report from these facts, in a few short paragraphs. Use only what's here: don't add anything that isn't in the facts.",
      facts: practiceFacts,
    },
  ],
  {
    "rw5-practice": {
      type: "practice",
      criteria: [
        { id: "rw5-k-order", text: "Starts with the dispatch and tells the rest in the order it happened, in the first person and the past tense." },
        { id: "rw5-k-attrib", text: "Gives Torres's account as hers (\"Torres told me she watched...\"), not as something the officer saw." },
        { id: "rw5-k-quote", text: "Quotes Ellis's words exactly, in quotation marks." },
        { id: "rw5-k-facts", text: "Describes what happened without conclusions such as \"he stole\" or \"he was lying\", and uses names rather than \"the suspect\"." },
        { id: "rw5-k-evidence", text: "Records the evidence: the drill and its price, the photographs, and the copy of the video." },
        { id: "rw5-k-nothing", text: "Adds nothing that isn't in the facts." },
      ],
      modelAnswer: [
        "At about 1630 hours, I was dispatched to Valley Hardware, 1200 River Road, for a shoplifter being held by store staff.",
        "",
        "When I arrived, I met the store's loss-prevention officer, Kim Torres, at the front door. Torres told me she watched a man take a cordless drill off a shelf, put it inside his jacket, and walk past the registers and out the front door without paying. She told me she stopped him on the sidewalk outside, and he came back into the store with her.",
        "",
        "In the store office, I met the man, who told me his name was Ryan Ellis. The drill was on the desk. Its price tag read $129.99. Torres showed me the store's video. It showed a man take the drill off a shelf, put it inside his jacket, and walk past the registers and out the front door.",
        "",
        'I asked Ellis what happened. He told me, "I was going to pay for it, I just forgot."',
        "",
        "I photographed the drill and its price tag. Torres gave me a copy of the video.",
      ].join("\n"),
    },
  },
);

export const STARTER_MODULES: StarterModule[] = [
  {
    key: "report-writing-basics",
    title: "Report Writing Basics",
    description: "Who reads a report, writing facts instead of conclusions, writing clearly and in order, and what a complete report holds. Written for any agency: it cites no state's law and no agency's policy.",
    lessons: [whoReads, factsNotConclusions, clearInOrder, complete, writeOne],
  },
];

export const starterModule = (key: string) => STARTER_MODULES.find((m) => m.key === key) ?? null;
