# LETA — Law Enforcement Training

A multi-agency training platform. Each agency gets its own private site with two halves built on its
own library of policy, forms and law:

- **Learn**: lessons on report writing, form completion, procedure, statutes and case law.
- **Test**: body-cam (YouTube or agency-uploaded) and written scenarios, graded by FTOs and admins
  with AI assistance.

Roles: **platform admin** (runs the platform, can't see agency training data), and per agency
**admin**, **FTO** and **trainee**. Sign-in is invite-only.

## Status

| Phase | Scope | State |
|---|---|---|
| 0 | Scaffold: Next.js 16, Tailwind 4, shadcn/ui, Supabase clients | Done |
| 1 | Agencies, memberships, invites, roles, FTO pairings, cohorts, RLS, platform admin | Built; schema live; RLS checks pass |
| 2a | Library: fillable form builder (upload, page rendering, PDF field import, layout editor, versions, preview), documents, procedures, policy rules, categories & events, objectives | Built; schema live; RLS checks pass; tried end to end signed in |
| 2b | AI: field detection on scanned and flat forms, document indexing and search (keywords and meaning), AI setup (proposed categories, events, objectives, procedures, policy rules and field guidance, each accepted by an admin), per-agency AI budgets | Built; schema live; RLS checks pass; tried live through AI Gateway. Report templates and rubrics move to phase 6 |
| 3 | Legal library and tutor: shared and private statutes and cases, each agency's training set (browse, paste citations, AI suggestions), AI-drafted elements and case briefs that an admin verifies, and a tutor that answers from those sources and cites them | Built; schema live; RLS checks pass; tried end to end with a fictional code, ordinances and case. CourtListener import is untried (it needs a token) |
| 4 | Learn: modules and lessons built from ten kinds of blocks, a studio where AI plans and writes them from the agency's own library, form walkthroughs and practice on the real form, feedback on writing, prerequisites and progress | Built; schema live; RLS checks pass; tried end to end as an admin, FTO and trainee |
| 5 | Demo agency: public links to its lessons and modules, limits and bot checks for visitors, link stats, and copying a demo module into an agency | Built; schema live; RLS checks pass; tried end to end signed out. BotID is untried (it only runs on Vercel) |
| 6 | Test: scenarios (written, YouTube or the agency's footage) with five kinds of tasks, AI that plans and writes them with answer keys from the agency's own library, report types, assignments with rules and due dates, a timed workspace that saves itself, and automatic scoring | Built; schema live; RLS checks pass; tried end to end as an admin, FTO and trainee. A YouTube scenario is untried in the browser |
| 7 | Review: a queue for FTOs and admins, AI's suggested scores and comments, scoring and overrides down to each form cell, comments on passages, sending work back for changes and approving it, lessons to go back to, and filled-in forms as PDFs | Built; schema live; RLS checks pass; tried end to end as an admin, FTO and trainee |
| 8 | Compliance check: AI compares lessons and scenarios with the whole law and case library and the agency's own policy, with proof for each finding; fixes, reasons and legal review; a stop on publishing and sharing while something serious is open; and checks again when a source changes | Built; schema live; RLS checks pass; tried end to end with planted mistakes, real ones it found, and a change to a shared statute |
| 9 | Dashboards for admins, FTOs, trainees and the platform, AI use against each agency's budget, support access that an agency gives and can see, report types to start from (warrant affidavits included), and an accessibility pass | Built; schema live; RLS checks pass; tried end to end as an admin, FTO, trainee and platform admin |

## Stack

- **Next.js 16** (App Router, Cache Components on, `src/proxy.ts` instead of middleware). Read the
  docs bundled in `node_modules/next/dist/docs/` before changing framework code (see `AGENTS.md`).
- **Supabase**: Postgres, Auth, Storage, `pgvector`. Row-level security enforces tenant isolation
  and roles.
- **shadcn/ui** (Base UI primitives) and Tailwind CSS 4.
- **Vercel** for hosting. **AI SDK 7 through Vercel AI Gateway**: Claude Opus 5.5 reads form pages,
  documents, statutes and opinions, writes lessons and scenarios and checks them, Claude Sonnet 5.5 is the tutor,
  gives feedback on practice and suggests scores, and `openai/text-embedding-3-small` powers search by meaning (`src/lib/ai/models.ts`).

## Set up

1. **Create a Supabase project**, then copy `.env.example` to `.env.local` and fill in the URL,
   publishable key and secret key (Project Settings → API Keys).

2. **Apply the schema and auth settings.**

   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push --remote   # runs supabase/migrations
   npx supabase config push        # invite-only sign-up, password rules, email templates
   ```

   **Set up custom SMTP before `config push`** (e.g. Resend) under Authentication → Emails → SMTP
   Settings. On the free plan Supabase rejects LETA's email templates while the project uses its
   built-in sender, and that sender only delivers to members of your Supabase organization. Without
   the templates, invite links don't land on `/auth/confirm` and won't sign people in.

   `config push` also pushes `auth.site_url` from `supabase/config.jsonc`, which every email link is
   built from. It's set to the live site, so change it (and `additional_redirect_urls`) for another
   deployment. Emailed links last 24 hours (`otp_expiry`, the most Supabase allows) and work once.

   **Raise the email rate limit** under Authentication → Rate Limits before inviting a class. It's one limit for
   the whole platform, 30 an hour by default. Invitations that hit it say so, and stay in the box to send later.

3. **Make yourself a platform admin.**

   ```bash
   npm run bootstrap:admin -- --email you@example.com --name "Your Name"
   ```

4. **Connect AI (optional).** Without it, documents are still indexed for keyword search and forms
   can be laid out by hand. To turn on field detection, search by meaning and AI setup:

   ```bash
   npm i -g vercel
   vercel login
   vercel link          # adds a VERCEL_OIDC_TOKEN to .env.local
   ```

   The token lasts 12 hours. Refresh it with `npm run env:pull`, which writes
   `.env.development.local` (it takes precedence over `.env.local` in development). Don't pull
   into `.env.local`: `vercel env pull` overwrites the file, Supabase keys included. Or set
   `AI_GATEWAY_API_KEY` in `.env.local` instead.

   AI Gateway refuses requests until the Vercel team has a payment method, even on free credit.
   Each agency has a monthly AI budget (default $50, set by a platform admin); runs that would
   exceed it are refused, and every call is logged in `ai_usage`. Prompts only go to providers
   that don't train on them; `AI_ZERO_DATA_RETENTION=true` also requires zero data retention
   (Vercel Pro or Enterprise).

5. **Run it.**

   ```bash
   npm run dev
   ```

   Sign in at http://localhost:3000/login, open **Platform admin**, create an agency and invite
   its first admin. Their home is **Build**, which walks them through the rest.

## Tests

```bash
npm test             # unit tests (Vitest)
npm run typecheck
npm run lint

# Row-level security checks against a DEVELOPMENT project:
ALLOW_DEV_SEED=1 npm run seed:dev      # test agencies + @leta.test accounts
npm run test:rls                       # signs in as each role and checks isolation
ALLOW_DEV_SEED=1 npm run seed:dev -- --clean
```

`seed:dev` writes random passwords for the test accounts to `.dev-credentials.json` (git-ignored).
Never run it against production.

`fixtures/forms/` holds a fictional sample storage form, fillable and flat, used by the PDF import
tests and for trying the form builder. Regenerate it with `node scripts/make-sample-forms.mts`.
`fixtures/documents/` holds a fictional three-page policy manual excerpt used by the indexing tests
and for trying AI setup. Regenerate it with `node scripts/make-sample-policy.mts`.
`fixtures/law/` holds a fictional criminal code, city ordinances and court opinion for trying the legal
library and tutor. Regenerate the code with `node scripts/make-sample-law.mts`.

Don't run `npm run build` while `npm run dev` is running: they share `.next/`, and the dev server's
render worker can crash.

## How tenancy works

- Every agency-owned table has `agency_id NOT NULL`. RLS policies call `SECURITY DEFINER` helpers
  in the non-exposed `private` schema: `is_member`, `has_role`, `is_fto_of`, `is_platform_admin`.
- Server code always goes through `requireMembership(slug, roles)` (`src/lib/tenant/guards.ts`)
  and uses the signed-in user's Supabase client, so the database checks permissions a second time.
  The secret-key client (`src/lib/supabase/admin.ts`) is only for auth-admin calls (invites),
  writing audit and usage rows, checking lesson exercises and scenarios (trainees can't read the answers or
  write their own results, so the server does both), storing what a compliance check found, checking training again
  when a source changes, links to footage, and showing the demo agency's library on public links.
- Platform admins see agency names, admins and counts, never trainees or training content, unless an
  agency's admin gives one of them [support access](#support-access).
- Each agency keeps at least one enabled admin (database trigger). Only a platform admin can change
  an agency's slug, status, demo flag or AI budget.

## Legal library

- **Shared and private.** Law and cases with no `agency_id` are the shared library: platform admins
  manage it under **Platform admin → Shared law**, and every agency sees its own
  state's and federal law, plus the ordinances of its own city and county or parish (`src/lib/law/places.ts`, and
  `private.law_reaches` in the database). An agency that serves a whole county sees every city's in it. Agency admins add private law and cases under **Library → Statutes and cases**.
- **Reading a code.** `src/lib/law/parse-statutes.ts` splits a file into numbered sections and works
  out what its numbers look like. If it splits a file wrongly, enter an example section number on the
  source and read it again. Uploading a new version matches sections by number, so training sets
  carry over. Elements are flagged when their statute's text changed.
- **Training set.** The sections and cases an agency picks are what its tutor, lessons
  and scenarios use. Elements and case briefs are drafted by AI or typed, and every quote is checked
  against the text. Trainees only see them once an admin verifies them.
- **Treatment.** Whether a case is still good law is recorded by a person. AI never sets it.
- **CourtListener (optional).** Set `COURTLISTENER_API_TOKEN` to import opinions by citation. Only the
  citation is sent. Without it, upload or paste the opinion.
- **Tutor.** Asked from the top of the **Law** page. It searches the agency's training set (or the whole library, if the agency allows it in
  Settings) and its documents, and cites each passage it used. A citation that matches nothing it
  looked up is marked as unsupported. Conversations are private to the person having them. Each
  member can ask 60 questions in 24 hours (`src/lib/tutor/limits.ts`), within the agency's AI budget.

## Learn

- **Modules and lessons.** A module is a short course in one category. A lesson is an ordered list of
  blocks (`src/lib/learn/blocks.ts`): text, a statute or case, a procedure, a worked example, a report to
  fix, writing practice, a knowledge check, a form walkthrough, form practice and a YouTube clip.
  Statutes, cases, forms and procedures are shown from the library as they are now, not copied in.
- **Studio** (admins and FTOs). Lessons have versions like forms do: draft, published, retired. Trainees
  keep the published version until a new one replaces it, and what they've finished stays finished.
  Publishing needs an admin, or an FTO when `fto_can_publish` is on. **Publish the module** on a module's page
  publishes its drafts one after another, then the module: each the way its own page would, checked first if it
  hasn't been, and one with a serious finding stays a draft, with the reason shown on its row.
- **AI writer.** "Plan a module" drafts the lessons and a plan for each from the agency's training set,
  documents, forms and procedures; then AI writes lessons from those plans, or rewrites one block. It's
  given the passages it may use, and `src/lib/learn/generate.ts` checks what comes back: citations of
  anything else, quotes that aren't in the text, and answers a form's cell can't hold are dropped. What was
  dropped, and what the library didn't cover, is listed for the reviewer. Nothing is published by AI.
- **Answers** are in `lesson_keys`, which trainees can't read. The server checks each exercise and shows
  the answers only with the result. A lesson is finished once every exercise has been passed: knowledge
  checks need every answer right, with any number of tries, and the others count when they're handed in.
- **Starter modules** (`src/lib/learn/starter.ts`). **Report Writing Basics** is five short lessons that hold in any
  state: who reads a report, facts not conclusions, clear and in order, complete without padding, and a narrative to
  write. It cites no law and no agency's policy, so nothing has to come out first. **Add it** in the Studio puts it in
  as drafts, each with a note asking for a read against the agency's own rules; **Publish the module** then checks
  each lesson against the agency's documents. Its tests hold it to the same rules as any lesson before publishing.
- **What comes next.** A lesson opened from an assignment goes on to that assignment's next unfinished lesson, in the
  order its card shows them, even into another module of a course, and its back link returns to the assignment
  (`?a=` on the lesson's address, `src/lib/scenarios/lesson-order.ts`). Opened anywhere else, it follows its module.
- **Feedback.** Claude Sonnet 5.5 compares writing with the lesson's criteria and the agency's standards.
  When AI is off, over budget or over the daily limit (`src/lib/learn/limits.ts`), trainees compare their
  work with the model answer instead.
- **When the law changes,** lessons that cite the old text say so, and the studio asks for them to be
  checked. Removing a statute or case from the training set lists the published lessons and
  scenarios that rely on it.

## Test

- **Scenarios** (Studio → Scenarios) are a call to work through: a briefing, the facts in writing or a video,
  exhibits, and tasks (`src/lib/scenarios/content.ts`): a report, forms, a procedure, legal analysis and
  questions. They're versioned and published like lessons. A *test* scenario can only be done when it's assigned;
  a *practice* one is open to every trainee.
- **Answers** are in `scenario_keys`, which trainees can't read: the forms the call needs and each cell's right
  answer with the words of the facts it comes from, the right steps, offenses and degrees, cases, a model report
  and a reviewer's guide that cites law and policy. A video's transcript and timeline are there too.
- **Policy rules** turn a scenario's category and events into the forms and procedures it needs. The editor says
  when the answers leave one out.
- **AI** plans scenarios from what staff want to test, then writes one at a time: the facts, the tasks and their
  answers, and each form's answer key in a call of its own. As with lessons, `src/lib/scenarios/generate.ts`
  checks every statute, case, step, cell and quote against what the AI was given, and lists what it dropped or
  couldn't find in the facts. AI can't watch videos; it works from the transcript and notes staff write.
- **Report types** (Library → Report types) are the agency's reports: their sections, and what each is scored on.
  A scenario keeps its own copy. New ones start from a template (`src/lib/scenarios/report-templates.ts`): incident,
  arrest, supplemental, use of force, DUI, and affidavits for search and arrest warrants. The templates hold common
  sections and criteria, not any agency's rules; AI can fill one in from the agency's own manual.
- **Footage** (Library → Footage) goes straight from the browser to the private `footage` bucket, in pieces, and
  carries on after a lost connection. Whoever uploads it confirms it's cleared for training. It plays through
  links the server makes for people who may watch it, which last four hours and are logged. Supabase's free plan
  takes files up to 50 MB; see `NEXT_PUBLIC_MAX_FOOTAGE_MB` in `.env.example`.
- **Assignments** (Test) give scenarios, and modules to study first, to trainees. FTOs assign to their own
  trainees only. Each has its own rules: time limit, number of tries, open or closed book, whether the forms are
  shown, and whether results show right away. An attempt keeps the rules it started with.
- **Working.** Trainees can't read a scenario's facts before they start it. Starting, saving and handing in go
  through database functions that check the rules and the clock, so a changed clock or an old tab can't get around
  them. Work saves itself. While a closed-book test is open, the law, lessons and tutor are shut.
- **Scoring.** `src/lib/scenarios/grade.ts` checks forms, steps, offenses, degrees, cases and choices. Claude
  Sonnet 5.5 scores free text on forms. When results show right away it also scores the report and the
  explanations; otherwise it suggests a score for each, and they wait for a person. Each task has a weight, and the
  percentage only counts what's been scored. The database adds it up (`private.refresh_grade`), whoever changes a
  score.

## Review

- **Whose turn it is** (Review). Tests with results after review go to the trainee's FTOs. Admins get the ones from
  trainees without an FTO and the ones that have waited more than three days, and can review the rest too
  (`reviewQueue` in `src/lib/scenarios/review.ts`). Nobody reviews their own work.
- **Scoring.** A reviewer accepts or changes AI's suggestions and can change any automatic score, with a comment.
  What it was is kept and can be put back. "Score it again" never touches what a person decided.
- **Comments** point at a passage the trainee wrote, a form cell, or a whole task. AI reads the work over first and
  suggests some (`read-over.ts`); a comment whose quote isn't in the trainee's own words is dropped, and trainees
  only see the ones a reviewer keeps.
- **Sending it back** opens the same attempt again, open book and without a clock. The trainee sees the summary,
  comments and lessons, but no scores, no answers and no name of anything they missed. What they hand in next is a
  new `submission_versions` row, and reviewers see what changed. A person's scores still stand for what didn't. It
  can't go back once the trainee has seen the answers.
- **Approving** needs every part scored. Then the trainee sees the scores, answers, comments and lessons.
- **Lessons to go back to** are suggested from what was missed: published lessons that cover the same statute, case,
  form or procedure, or teach an objective of a task that went poorly (`remedy.ts`). In practice trainees get them
  right away.
- **Filled-in forms** download as a PDF with the answers on the agency's own form (`src/lib/forms/fill-pdf.ts`),
  marked as a training copy. If the form's PDF is locked, the pictures of its pages are used.
- **Where the rules are.** Scores, decisions and summaries are written by database functions that check who's asking
  and that it's the newest hand-in. Comments and lessons go through row-level security. Hosted Supabase gives
  signed-in users every right on new tables, so a migration has to revoke what they shouldn't have before it grants
  single columns (`20261208000200_table_rights.sql`).

## Compliance check

A check reads one lesson or scenario, its answers and model reports included, against the law and cases in the whole
library and the agency's own documents and procedures. It's a help for reviewers, not legal advice: "nothing found"
means nothing conflicts with what's uploaded.

- **How it works** (`src/lib/compliance/check.ts`). The server gathers what the content cites and what searches of the
  whole library turn up, and Claude Opus 5.5 compares the content with it. `findings.ts` then looks up every quote. A
  finding about words that aren't in the content is dropped. One its source doesn't back up is kept as *not
  verified* and minor. Only a proven one can be serious. Repealed sections and overruled cases are found without AI.
- **What a check is about.** The exact text (`content_hash`). Change a word and it needs a new check; reasons people
  gave for dismissing a finding carry over while its words and source are the same.
- **When it runs.** After AI writes something, when someone publishes a text that hasn't been checked, from the editor
  or the Compliance page, and when a source changes.
- **Deciding.** Whoever may publish can apply the fix, dismiss the finding with a reason, or leave it for legal review,
  which keeps it open.
- **Publishing and sharing.** While something serious is open, database triggers refuse to publish that text unless a
  reason is given, and refuse new public links. The reason is kept with the answers, which only staff read, and in
  the activity log. Links that are already out keep working. Without AI connected, content is published with a note
  that it wasn't checked.
- **When a source changes.** Triggers mark the checks of everything that uses the statute, case, document, procedure
  or form: in every agency for shared law, in one for its own. Adding a document doesn't mark anything; the
  Compliance page lists what was checked before that. The action that made the change then checks published
  content again on each agency's own AI budget (`recheck.ts`), and `/api/cron/compliance` picks up what's left once a
  day (`vercel.json`). Set `CRON_SECRET` in Vercel to turn that on.

## Dashboards

- **Where.** Home shows each person what to do next and how things stand; an admin's is Build. A trainee's Home is their to-do list too:
  the one thing to do next, then every assignment with its lessons and scenarios; their own figures are under
  **Results**. For staff, **Results** has the list, **Progress**, **Mastery** (people by objective) and, for admins,
  **Review times**. **More settings** has **Activity**. **Platform admin → Agencies** shows people, files and
  AI spending, and nothing about training.
- **What counts.** Assigned tests that are handed in, once their results are out. If someone did a scenario more than
  once, the last time counts. An objective is judged by the tasks of its kind, or by the whole test when there are
  none. Practice never counts. Trainees see the same figures for themselves as staff do.
- **Good is 80%** and *needs work* is under 60% (`GOOD` and `WEAK` in `src/lib/insights/mastery.ts`).
- **Who sees whom.** The figures come from database functions (`training_report`, `training_status`,
  `review_speed`) that first work out whose the caller may see: all of them for admins, their own trainees for FTOs,
  themselves for trainees.

## AI budgets

A platform admin sets each agency's monthly budget. Every AI run is priced beforehand and refused if it would go over
(`assertWithinBudget` in `src/lib/ai/usage.ts`), with a message that says what's used and what the run costs. What a
run really cost is recorded afterwards, so runs that overlap can go slightly over. The month is in
UTC. **People at agencies are never shown any of this:** screens, messages and emails don't mention AI, models, tokens,
cost or the budget, because the subscription covers it, and `src/lib/wording.test.ts` fails if one does. They're still
told when something was scored or drafted automatically and could be wrong. When the budget runs out they're told Elassan
can't do it right now, and the reason is in the server log and on the platform's agency page.

## Support access

An agency's admin can let one platform admin look into their agency for up to seven days, with a reason, under
**Admin → Settings**. Ending it works at once.

- **One way in.** A grant opens no tables. It lets that person call `support_read()`, which returns one section at a
  time and logs the look before it reads anything. Admins see who looked at what, and when.
- **What it shows.** How the agency is set up, its people, titles and status of its library and training, test results
  and the activity log. Never what trainees wrote, scenario answers, conversations with the tutor, footage or files.
  Nothing can be changed.

## Build

An admin's home is **Build** (`/a/[agency]/build`). While the library is empty it's five steps, from uploading policy
to training trainees can do. Each step is a page of its own, with every step across its top and **Next** at its
bottom; the first step not done is amber, steps done are green (`src/lib/build/steps.ts`). Once there's policy or law
to teach from, **Make a Lesson** comes first on the page, then the newest lessons, with the library's steps smaller
underneath.

1. **Policy.** Upload the policy manual and general orders. A document's title, version, effective date and revised
   date are read from its first and last pages (`src/lib/library/read-details.ts`), and a date that isn't in the text is
   dropped; an admin corrects them with the pencil in the list. Then AI suggests categories, events,
   objectives, procedures and policy rules from it, and they're **accepted straight away**, in the order the library
   needs them. Suggestions whose quote wasn't found in the document wait for a person under AI suggestions. A long
   manual is read in parts of about 50,000 characters that end where its chapters do (`src/lib/library/parts.ts`), six at
   a time, a request per six: first its list of chapters, for one shared set of categories, then each part. The parts
   are read by Claude Haiku 5.5, which at that size finds what Opus does. What's done is known from the recorded runs, so
   **Carry on setting up** in the document list picks up where it stopped.
2. **Laws.** The admin says where the agency is, then trains on whole books from the shared library or ticks parts of
   them, by hand, by AI suggestion or by pasted citations. What's missing is uploaded, any number of files at once
   (`src/components/law/bulk-law-upload.tsx`): each is named from its first pages, split into sections, and made
   searchable by meaning 500 sections a request, so a whole city code doesn't run out of time.
3. **Report standards.** Upload the report-writing manual. Once it's read, AI sets up the incident, arrest and
   supplemental reports from it, a request each, and any other kind is a button (`buildReportType` in
   `src/app/a/[agency]/build/actions.ts`). Without AI, or if AI can't, the ready-made template is used.
4. **Footage and forms** (optional). Upload body-cam footage and forms.
5. **Lessons and tests.** Make a lesson, described below, and every lesson made. The Report Writing Basics starter is
   offered here too. It's done once a lesson is published; a test is optional.

FTOs who may build training get **Create training**, which is step 5 alone; the library is an admin's.

### Make a lesson

One card (`src/app/a/[agency]/build/lesson-builder.tsx`), and one lesson that brings everything together: "a traffic stop
for failure to maintain lane that ends in a tow, the reasons we can tow, and how to document it".

- **What to teach**, in a sentence or two, or one of the examples.
- **What goes in it**: tick any of law, case law, policy, a scenario, report writing and forms. A scenario is one call
  that runs through the whole lesson. Report writing uses one of the agency's report types, its sections and what it's
  scored on. A part the library has nothing for says what to add.
- **What it uses** is up to AI, or chosen: the lists show the best matches for the lesson first (`src/lib/learn/choose.ts`),
  down to a section of the policy manual. Anything ticked in a list is all the lesson uses from it.
- **How much**: one lesson, or a few for a bigger subject. **A graded test** can be added then or later, on the same
  parts and sources, and on footage if there is some: AI can't watch video, so the admin gives what happens in it,
  starting from the footage's notes.

The choices are kept as the first lines of each lesson's plan ("Goes in: Law; Policy; Scenario", "Statutes to use: …";
`src/lib/learn/recipe.ts`), so staff can read and change them in the lesson's details, and finishing or rewriting a lesson
keeps to them. The writer is only given what they allow. Asking for something else when rewriting still works. A plan
without those lines, like one planned in the Studio, may use anything.

A new lesson is held to what was ticked (`missingParts`): if AI comes back without the report or form to fill in, that
exercise is written in a call of its own, and anything still without a block is noted for staff. What the library didn't
have ("no statute on failing to maintain a lane"), and where its sources disagree, is kept in the plan and shown under
**Read Before You Publish** on the topic's page with the check's findings. Trainees never see it.

AI plans a **topic** (a module) with the lesson in it, writes it and checks it against law and policy, then does the
same for the test, which is linked by `scenarios.module_id` (`20261214000100_scenario_module.sql`). It runs from the
browser, so each part is saved as it's done. The topic's page shows what goes in it, its lessons and test to read, and
one main button for what's next: finish writing, publish everything (each the way its own page would, a serious finding
keeping it a draft), then **Assign to trainees**, which opens a new assignment with the lessons first, then any test.

## Look

Pages are a light blue-gray with white cards on them; a bordered panel inside the page is a card by default
(`globals.css`). Where something stands has a color: green for done (`--done`), amber for do this next (`--next`,
and `--next-fill` to fill a mark or edge a card), gray for later. A few choices show as buttons to click
(`src/components/forms/choice-group.tsx`) instead of a dropdown: roles, FTOs and cohorts when there are a few, test or
practice, difficulty, when results show, how forms are given, the tutor's scope, a document's kind. Long lists stay
dropdowns.

## Finding your way around

- **The menu** runs down the left in navy (`src/components/shell/sidebar.tsx`), with each role's few main pages and,
  smaller under a line, lookups and settings. On narrow screens it's a navy bar whose Menu button slides it in.
  - **Admins:** Build, People, Review, Results; then Law and tutor, Trainee view, More settings.
  - **FTOs:** Home, Review, My trainees, and Create training when the agency lets FTOs build; then Law and tutor, and
    Trainee view.
  - **Trainees:** Home (their assignments), Learn (lessons, and practice scenarios under them), Results, Law. Old
    links to `/test` and `/practice` take them to the right one of these.
  - **Platform admins:** Agencies, Demo requests, Shared law, Public links.
  An agency's brand color, if it sets one in its settings, is its menu's color.
- **Results** (My trainees, for FTOs) has three tabs: Trainees, Progress, and Assignments (`/test`).
- **More settings** (`/admin`) lists everything that isn't on the main pages, in three groups: the Library part by
  part, the Studio's full editors (modules and lessons, tests, courses, compliance checks), and the agency's
  settings, AI use and activity log.
- **Studio for FTOs** only when the agency turns on *FTOs build lessons and scenarios* in Settings, and publishing as
  well only with *and publish them*. Otherwise FTOs review and assign what admins publish. `requireBuilder` in
  `src/lib/tenant/guards.ts` checks it on every Studio page and action.
- **The Library** is in three groups down the side, by how much a new agency needs them (`src/lib/library/sections.ts`):
  **Start here** (documents, and statutes and cases), **Add when you need them** (forms, procedures, report types,
  footage) and **AI can suggest these** (categories and events, objectives, policy rules). The overview lists every
  section with what's in it, and marks the first two as needed while they're empty. Statutes, codes and cases are one
  section with three views.
- **AI suggestions.** The overview has AI read the documents; what it suggests waits under **AI suggestions**, all
  in one place, and on the page each belongs to. **Accept all** adds them in the order the library needs them
  (categories and events before what names them) and leaves any whose quote wasn't found in its document for a
  person to check.
- **People** is one table: role, FTO and cohort for everyone, changed in place or for many trainees at once. A new
  trainee can be paired with an FTO in the invitation.
- **Inviting** (`src/lib/invites.ts`). One person, or a list pasted from a spreadsheet: a name, email and badge or
  cadet number per line, read by `src/lib/invite-list.ts`, which the dialog's preview uses too. The invitation names
  the agency and who sent it (`supabase/templates/invite.html` reads them from the user's metadata). Someone invited
  before who never accepted gets a new invitation; someone who already signs in is added straight away and emailed to
  say so. **Not accepted yet** lists who hasn't, and one button sends them all again.
- **Shortcuts.** A published scenario or module has **Assign**, a trainee's page has **Assign work**, publishing offers
  to assign it, and a review has **Next one**.
- **Asking first.** Anything hard to undo asks in the app's own dialog (`src/components/ui/confirm.tsx`), with buttons
  that say what they do. Deleting a review comment or a tutor conversation asks nothing and offers Undo instead.

## Email notices

- **Who gets what.** Trainees: new work, and a review that comes back approved or for changes. FTOs and admins: each
  morning that tests are waiting for them, a list of them. Admins: a summary on Mondays. Everyone chooses under
  **Email notices** in the account menu (`/account/notifications`).
- **Sending** (`src/lib/notices/`). Through Resend, with `RESEND_API_KEY` and `EMAIL_FROM` set in Vercel. Only
  production sends; elsewhere the emails go to the server log, so trying things never mails a real person. Each one is
  recorded in `notice_log` before it goes, so nothing is sent twice. Only people who can sign in get them.
- **When.** New work and reviews right after they happen. The morning list and the Monday summary from
  `/api/cron/notices` at 13:00 UTC (`vercel.json`), which needs `CRON_SECRET` like the compliance check. Times in an
  email are in the agency's state's time zone.

## Accessibility

Pages are checked with axe against WCAG 2.2 AA. Everything can be done with a keyboard, except that a review comment on
one passage needs its words selected first; a comment on the whole section or task does not.

- Each page has a skip link, one `<h1>` and a `<main id="main">`. Headings don't skip a level.
- Forms can be filled in on the page itself or as a plain list. In the layout editor, the plus button adds a field,
  arrow keys move it and Alt with an arrow key resizes it.
- Charts give every figure as text too, and never rely on color alone.
- Videos have no captions of their own. A scenario's transcript is for staff, because it can hold answers; add the
  words as an exhibit for a trainee who can't hear it.

## Demo agency and public links

- **One demo agency.** A platform admin creates it on the Agencies page (tick "demo agency") and becomes its
  admin. It's an ordinary agency with made-up policy and forms, built with the same studio.
- **Public links.** On a published module or lesson there, platform admins get **Share publicly**. Anyone with
  the link opens it at `/share/…` without signing in; search engines are told not to list it. Links can end on
  a date and be turned off for good. **Platform admin → Public links** lists them all with their numbers.
- **Asking for a demo.** The links' pages have a **Request a demo** button. See [Requests for a demo](#requests-for-a-demo).
- **Only the demo agency.** A database trigger refuses a link for any other agency, for the server's secret key
  too, and a link stops if its agency stops being the demo agency.
- **What visitors can reach.** The `anon` role can't read any table and can call one function,
  `get_shared_content(token)`, which returns published titles and blocks and never answers. The server checks
  exercises and keeps none of what visitors write. Their progress is in their own browser.
- **AI feedback** is off unless the link has it. Then it's limited for each visitor, each network and the whole
  link per day (`record_share_event`), charged to the demo agency's AI budget, and refused when Vercel BotID
  thinks the visitor is a bot. BotID only runs on Vercel; locally everyone counts as a person.
- **Counting visitors** uses a random cookie and a hash of the network address that changes daily. Neither
  identifies anyone.
- **Copying.** Admins and FTOs of any agency can copy a published demo module into their studio as drafts.
  References to the demo agency's documents, forms and procedures are taken out, and each lesson lists what to
  put in their place.

## Requests for a demo

- **Where.** The homepage and every public demo link have **Request a demo**, and a panel after each demo lesson asks
  again. Both open `/request-demo`, a public form: name, work email, agency and state, and optionally phone, title,
  how many sworn officers and what they'd like to see.
- **What happens.** The server keeps each request in `demo_requests` and emails every platform admin, with where it
  came from: the homepage, or which demo link. **Platform admin → Demo requests** lists them, newest first, with how
  each is going (new, contacted, closed); the Agencies page says when new ones are waiting.
- **Bots.** A field people never see catches simple bots, Vercel BotID checks the rest, and one network can send five
  a day. A request BotID takes for a bot is kept but nobody is emailed; it's listed apart, in case it's real. Links to
  the form are full page loads, so BotID's script is ready there (`src/instrumentation-client.ts`).
- **Who sees them.** Only platform admins read requests, and they change only how each is going
  (`20261213000100_demo_requests.sql`). Visitors and agency members can't read or write them.

## Cache Components

Reading the session or route params is request-time data, so it must sit behind `<Suspense>`:
agency pages are wrapped by `src/app/a/[agency]/loading.tsx`, and layouts put their dynamic parts
(header, user menu) in their own `<Suspense>` boundaries. Don't `await` the session at the top of a
layout.
