import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { SplitFrameMark } from "@/components/brand/split-frame";
import { SkipLink } from "@/components/shell/skip-link";
import { cn } from "@/lib/utils";

// The public homepage, in the Split Frame brand: Night Navy fields, Paper reading surfaces, Brass for the mark and the
// main buttons, Space Grotesk headlines. Its claims are the platform's own behavior, described in the README.

const TITLE = "Elassan · Train to your standard";
const DESCRIPTION =
  "A training platform built around each law enforcement agency's own standards. Officers learn report writing, forms and procedures, then apply them in scenarios reviewed by instructors.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: "Elassan", type: "website", url: "/" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

// A full page load to the form, not a client-side one, so its bot check is ready there (src/instrumentation-client.ts).
const DEMO = "/request-demo?from=home";

const STAGES = [
  {
    name: "Learn",
    lead: "Practice writing and form completion using the materials the agency teaches.",
    points: ["Lessons from your policy manual and report standards", "Walkthroughs and practice on your own department forms", "The statutes and case law your agency enforces"],
  },
  {
    name: "Test",
    lead: "Apply that training in a written or video scenario.",
    points: ["Written calls, or body-cam footage your agency has cleared", "Write the report, fill in the forms, lay out the procedure", "Time limits and closed-book rules set by your instructors"],
  },
  {
    name: "Review",
    lead: "Get feedback from an FTO or instructor and revise assigned work.",
    points: ["Comments on the exact passage or form field", "Work sent back for changes, then approved", "Lessons suggested for whatever was missed"],
  },
];

const SAFEGUARDS = [
  {
    title: "Drafted from your sources",
    body: "AI drafts lessons and scenarios from your policy, forms and the law you enforce, and every quote is checked against the text it came from.",
  },
  {
    title: "Checked before it's published",
    body: "Each lesson and scenario is compared with your law and policy. A serious conflict holds it back until someone on your staff decides.",
  },
  {
    title: "Scored by your reviewers",
    body: "On reviewed work, AI suggests scores and comments. FTOs and instructors accept or change them, and trainees see only what a reviewer keeps.",
  },
  {
    title: "Private to your agency",
    body: "Each agency has its own invitation-only site. Our staff can't open your training unless your admin grants access, for up to seven days, with every look logged.",
  },
];

/** Brass, with Navy text: the brand's main button. 4.9:1. */
const primaryButton =
  "inline-flex h-12 items-center justify-center rounded-md bg-brand-brass px-6 text-[0.95rem] font-semibold text-brand-navy transition-colors hover:bg-[color-mix(in_oklab,var(--color-brand-brass),white_14%)]";
/** Focus on Navy: a Brass outline, 4.9:1 against the field. (`outline-none` also clears the style, so it's set again.) */
const focusOnNavy = "outline-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-solid focus-visible:outline-brand-brass";
/** Focus on Paper: a Navy outline. */
const focusOnPaper = "outline-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-solid focus-visible:outline-brand-navy";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col bg-brand-paper text-brand-navy">
      <SkipLink />

      <header className="bg-brand-navy text-brand-paper">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="flex h-18 items-center justify-between gap-4 border-b border-brand-paper/12">
            <Logo tone="light" className="text-[0.95rem] sm:text-base" />
            <nav aria-label="Account" className="flex items-center gap-2 sm:gap-3">
              <Link href="/login" className={cn("inline-flex h-11 items-center rounded-md px-3 text-sm font-medium text-brand-paper/85 hover:text-brand-paper", focusOnNavy)}>
                Sign in
              </Link>
              <a href={DEMO} className={cn(primaryButton, focusOnNavy, "hidden h-11 px-4 text-sm sm:inline-flex")}>
                Request a demo
              </a>
            </nav>
          </div>
        </div>
      </header>

      <main id="main" className="flex-1">
        {/* The hero continues the header's Navy field. */}
        <section aria-labelledby="hero-title" className="bg-brand-navy text-brand-paper">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-16 pb-20 sm:px-8 sm:pt-20 sm:pb-24 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pt-24 lg:pb-28">
            <div>
              <p className="text-xs font-semibold tracking-[0.2em] text-brand-brass uppercase">Law enforcement training</p>
              <h1 id="hero-title" className="mt-5 font-display text-5xl leading-[1.02] font-semibold tracking-tight text-balance sm:text-6xl lg:text-7xl">
                Train to your standard.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-pretty text-brand-paper/80 sm:text-xl">
                Give officers a place to practice report writing, complete department forms, and apply agency policies and procedures.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <a href={DEMO} className={cn(primaryButton, focusOnNavy)}>
                  Request a demo
                </a>
                <Link
                  href="/login"
                  className={cn(
                    "inline-flex h-12 items-center justify-center rounded-md border border-brand-paper/30 px-6 text-[0.95rem] font-medium text-brand-paper transition-colors hover:border-brand-paper/60 hover:bg-brand-paper/5",
                    focusOnNavy,
                  )}
                >
                  Sign in
                </Link>
              </div>
              <p className="mt-5 text-sm text-brand-paper/70">Officers and trainees: access is by invitation from your agency.</p>
            </div>

            <FeedbackSample />
          </div>
        </section>

        <section aria-labelledby="agency-title" className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
          <div className="grid gap-6 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5">
              <p className="text-xs font-semibold tracking-[0.2em] text-brand-slate uppercase">For agencies</p>
              <h2 id="agency-title" className="mt-4 font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">
                Your agency&apos;s own training site.
              </h2>
            </div>
            <p className="text-lg leading-relaxed text-pretty sm:text-xl lg:col-span-7 lg:pt-9">
              Elassan gives each agency its own training site, built around its policies, procedures and forms. Trainees apply what they learn in
              written and video scenarios. Field training officers and instructors review their work with AI assistance.
            </p>
          </div>

          <ol className="mt-16 grid gap-12 sm:mt-20 lg:grid-cols-3 lg:gap-10">
            {STAGES.map((stage, i) => (
              // On a tablet each stage is a row, its points beside it; from desktop up the stages are three columns.
              <li key={stage.name} className="border-t border-brand-navy/15 pt-6 md:grid md:grid-cols-2 md:gap-10 lg:block">
                <div>
                  <div className="flex items-center gap-3" aria-hidden>
                    <span className="font-mono text-xs text-brand-slate">0{i + 1}</span>
                    <span className="h-0.5 w-8 bg-brand-brass" />
                  </div>
                  <h3 className="mt-4 font-display text-2xl font-semibold tracking-tight">{stage.name}</h3>
                  <p className="mt-2 leading-relaxed text-pretty">{stage.lead}</p>
                </div>
                <ul className="mt-5 space-y-2.5 text-[0.95rem] text-brand-slate md:mt-9 lg:mt-5">
                  {stage.points.map((point) => (
                    <li key={point} className="flex gap-3">
                      <span className="mt-[0.7em] h-px w-3 shrink-0 bg-brand-navy/40" aria-hidden />
                      {point}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="safeguards-title" className="bg-brand-navy text-brand-paper">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5">
              <p className="text-xs font-semibold tracking-[0.2em] text-brand-brass uppercase">Instructors stay in charge</p>
              <h2 id="safeguards-title" className="mt-4 font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">
                AI assists. Your instructors decide.
              </h2>
              <p className="mt-5 max-w-md text-lg leading-relaxed text-pretty text-brand-paper/75">
                Nothing reaches a trainee until someone on your staff publishes it, and AI never publishes anything itself.
              </p>
            </div>
            <ul className="grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:col-span-7">
              {SAFEGUARDS.map((item) => (
                <li key={item.title} className="border-t border-brand-paper/15 pt-5">
                  <h3 className="flex items-center gap-2.5 font-display text-lg font-semibold">
                    <SplitFrameMark className="h-3 text-brand-brass" />
                    {item.title}
                  </h3>
                  <p className="mt-2 leading-relaxed text-pretty text-brand-paper/75">{item.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="demo-title" className="mx-auto max-w-6xl px-5 pt-20 pb-12 sm:px-8 sm:pt-28 sm:pb-14">
          <div className="flex flex-col gap-8 border-y border-brand-navy/15 py-12 lg:flex-row lg:items-center lg:justify-between lg:gap-16">
            <div className="max-w-2xl">
              <h2 id="demo-title" className="font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">
                See Elassan with your own policy.
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-pretty text-brand-slate">
                Tell us about your agency, and we&apos;ll set up a demo for you and your training staff and answer your questions.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-3">
              <a href={DEMO} className={cn(primaryButton, focusOnPaper)}>
                Request a demo
              </a>
              <p className="text-sm text-brand-slate">
                Have an invitation?{" "}
                <Link href="/login" className={cn("rounded-sm font-medium text-brand-navy underline underline-offset-4 hover:decoration-2", focusOnPaper)}>
                  Sign in
                </Link>
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 pb-10 text-sm text-brand-slate sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <Logo className="text-sm" />
        <p>Training use only. Never enter real case information or criminal justice information.</p>
      </footer>
    </div>
  );
}

/**
 * What review looks like: an FTO's comment on a passage of a trainee's practice report. It's drawn in the product's own
 * type, Geist, on a Paper sheet; the narrative and the people in it are made up.
 */
function FeedbackSample() {
  return (
    <figure className="w-full max-w-xl justify-self-center lg:justify-self-end">
      <div className="overflow-hidden rounded-xl bg-brand-paper text-brand-navy shadow-[0_30px_80px_-20px_rgb(0_0_0/0.55)] ring-1 ring-brand-paper/10">
        <div className="flex items-center justify-between gap-3 border-b border-brand-navy/10 px-5 py-3.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">Traffic collision</p>
            <p className="text-xs text-brand-slate">Practice scenario · Incident report</p>
          </div>
          <span className="shrink-0 rounded-full bg-brand-navy/[0.07] px-2.5 py-1 text-xs font-medium">Sent back for changes</span>
        </div>

        <div className="px-5 pt-5 pb-6">
          <p className="text-xs font-semibold tracking-[0.14em] text-brand-slate uppercase">Narrative</p>
          <p className="mt-2.5 text-[0.95rem] leading-relaxed">
            I responded to a report of a crash. When I arrived, I saw a silver sedan stopped against a light pole with damage to its front bumper.{" "}
            <mark className="rounded-[3px] bg-brand-brass/25 px-0.5 text-brand-navy underline decoration-brand-brass decoration-2 underline-offset-4">
              The driver ran the red light and hit the pole.
            </mark>{" "}
            A woman waiting at the bus stop said she saw it happen.
          </p>

          <div className="mt-5 rounded-lg border border-brand-navy/10 bg-white/70 p-4">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-brand-navy px-2 text-[0.7rem] font-semibold tracking-wide text-brand-paper" aria-hidden>
                FTO
              </span>
              <p className="text-sm">
                <span className="font-semibold">Field training officer</span>
                <span className="text-brand-slate"> · on the highlighted passage</span>
              </p>
            </div>
            <p className="mt-3 text-[0.95rem] leading-relaxed">
              Add the time and location where they are known. In your narrative, separate what you saw from what the witness told you.
            </p>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-center text-sm text-brand-paper/70 lg:text-right">An FTO&apos;s comment on a trainee&apos;s practice report.</figcaption>
    </figure>
  );
}
