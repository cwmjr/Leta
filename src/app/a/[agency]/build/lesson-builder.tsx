"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { RunProgress, type RunItem } from "@/components/build/run-progress";
import { CheckTiles, type CheckTile } from "@/components/forms/check-tiles";
import { ChoiceGroup } from "@/components/forms/choice-group";
import { formatUsd } from "@/lib/ai/models";
import { CHECK_COST } from "@/lib/compliance/cost";
import type { FoundParts } from "@/lib/learn/choose";
import { LESSON_COST, MAX_INTENT_CHARS, PLAN_COST } from "@/lib/learn/generate";
import { SOURCE_PARTS, tasksFor, type LessonCount, type Part } from "@/lib/learn/recipe";
import type { TaskType } from "@/lib/scenarios/content";
import { PLAN_SCENARIOS_COST, SCENARIO_COST } from "@/lib/scenarios/generate";
import type { ActionState } from "@/lib/types";
import type { PlanInput, PlanState, WriteState } from "../studio/actions";
import type { PlanRequest, ScenarioPlanState, ScenarioWriteState } from "../studio/scenarios/actions";
import { NO_PICKS, SourceChooser, type Picks } from "./source-chooser";

type Props = {
  slug: string;
  /** What can go in a lesson, and how much of it the library has. */
  tiles: CheckTile<Part>[];
  reportTypes: { id: string; name: string }[];
  /** Footage AI may work from, with the notes on it. */
  videos: { id: string; title: string; notes: string }[];
  /** What a test can ask of trainees here, besides a report: questions always, the law, forms and procedures when there are some. */
  tasks: TaskType[];
  find: (query: string) => Promise<{ found?: FoundParts; message?: string }>;
  plan: (input: PlanInput) => Promise<PlanState>;
  planTest: (input: PlanRequest) => Promise<ScenarioPlanState>;
  parts: (moduleId: string) => Promise<{ lessons: { id: string; title: string }[]; tests: { id: string; title: string }[] }>;
  writeLesson: (lessonId: string) => Promise<WriteState>;
  writeTest: (scenarioId: string) => Promise<ScenarioWriteState>;
  check: (kind: "lesson" | "scenario", id: string) => Promise<ActionState>;
};

/** Where to start, one click each. In plain words, so they hold in any state. */
const EXAMPLES: { name: string; intent: string; parts: Part[] }[] = [
  {
    name: "Traffic stop with a tow",
    intent: "A traffic stop for failure to maintain lane that ends in a tow. Cover the reasons we can tow a vehicle, and how to document the stop and the tow correctly.",
    parts: ["law", "policy", "scenario", "report"],
  },
  {
    name: "Shoplifting arrest",
    intent: "A shoplifting call where the suspect is still at the store. Cover what makes it theft, when to cite and when to arrest, and how to put the probable cause in the report.",
    parts: ["law", "policy", "scenario", "report"],
  },
  {
    name: "Searching a car",
    intent: "Searching a vehicle on a traffic stop: consent, probable cause and inventory. Cover what the courts allow and what our policy adds.",
    parts: ["law", "cases", "policy", "scenario"],
  },
  {
    name: "Clearer narratives",
    intent: "Writing the narrative for a domestic call: facts instead of conclusions, who said what, and nothing left out.",
    parts: ["policy", "report"],
  },
];

/** What most lessons have. Case law and forms are a tick away. */
const USUAL: Part[] = ["law", "policy", "scenario", "report"];
const NO_VIDEO = "none";
const PLAIN_REPORT = "plain";
/** More kinds of report than this are easier to find in a list than as buttons. */
const FEW_REPORTS = 4;
/** About how many lessons "a few" comes to, for the estimate. */
const A_FEW = 4;

const lessonsIn = (count: number) => `${count} ${count === 1 ? "lesson" : "lessons"}`;

/**
 * Makes a lesson: what to teach in a sentence or two, ticks for what goes in it (law, case law, policy, a scenario,
 * report writing, forms), and one button. Everything else has a sensible answer already. AI plans and writes it, and
 * a graded test if there's to be one, checking each against the agency's law and policy. It runs from this page, a
 * request each, so every part is saved as it's done; then it opens to read.
 */
export function LessonBuilder(props: Props) {
  const router = useRouter();
  const ready = props.tiles.filter((t) => !t.missing).map((t) => t.value);
  const [intent, setIntent] = useState("");
  const [ticked, setTicked] = useState<Part[]>(USUAL);
  const [picks, setPicks] = useState<Picks>(NO_PICKS);
  const [report, setReport] = useState(props.reportTypes[0]?.id ?? PLAIN_REPORT);
  const [count, setCount] = useState<LessonCount>("one");
  const [extras, setExtras] = useState<"test"[]>([]);
  const [video, setVideo] = useState(NO_VIDEO);
  const [transcript, setTranscript] = useState("");
  const [items, setItems] = useState<RunItem[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);

  const parts = ticked.filter((p) => ready.includes(p));
  const sources = SOURCE_PARTS.filter((p) => parts.includes(p));
  const withTest = extras.includes("test");
  const chosenVideo = withTest ? props.videos.find((v) => v.id === video) : undefined;
  const reportTypeId = parts.includes("report") && report !== PLAIN_REPORT ? report : null;
  const reportChoices = [...props.reportTypes.map((t) => ({ value: t.id, label: t.name })), { value: PLAIN_REPORT, label: "Plain narrative" }];

  const nothingToTeach = !parts.some((p) => p !== "scenario");
  const needs =
    intent.trim().length < 10
      ? "Say what to teach first."
      : nothingToTeach
        ? "Tick what it teaches: law, case law, policy, report writing or forms."
        : chosenVideo && transcript.trim().length < 40
          ? "Say what happens in the video."
          : null;

  const cost = PLAN_COST + (count === "one" ? 1 : A_FEW) * (LESSON_COST + CHECK_COST) + (withTest ? PLAN_SCENARIOS_COST + SCENARIO_COST + CHECK_COST : 0);
  const minutes = count === "several" ? "ten to twenty minutes" : withTest ? "about ten minutes" : "about five minutes";

  // Footage starts with the notes already kept on it, to add to or replace.
  const chooseVideo = (id: string) => {
    setVideo(id);
    setTranscript(props.videos.find((v) => v.id === id)?.notes ?? "");
  };
  const fillExample = (example: (typeof EXAMPLES)[number]) => {
    setIntent(example.intent);
    setTicked(example.parts);
    setPicks(NO_PICKS);
  };

  const set = (key: string, change: Partial<RunItem>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i)));

  const go = async () => {
    const what = count === "one" ? "lesson" : "lessons";
    setError(null);
    setRunning(true);
    setMade(null);
    setItems([
      { key: "plan", label: `Planning the ${what}`, state: "doing" },
      { key: "write", label: `Writing the ${what}`, state: "waiting" },
      ...(withTest ? [{ key: "plan-test", label: "Planning the test", state: "waiting" as const }, { key: "t", label: "Writing the test", state: "waiting" as const }] : []),
    ]);
    const stop = (key: string, message = "That didn't work.") => {
      // The line it stopped on says why.
      set(key, { state: "failed", message });
      setRunning(false);
    };
    try {
      const ids = (part: keyof Picks) => picks[part].map((p) => p.id);
      const planned = await props.plan({
        intent,
        categoryId: null,
        made: { count, recipe: { parts, picks: { law: ids("law"), cases: ids("cases"), policy: ids("policy"), forms: ids("forms") }, reportTypeId } },
      });
      if (!planned.ok || !planned.moduleId) return stop("plan", planned.message);
      const moduleId = planned.moduleId;
      setMade(moduleId);
      const { lessons } = await props.parts(moduleId);
      const missing = planned.gaps?.length ? `Gaps in your library: ${planned.gaps.slice(0, 3).join(" ")}` : undefined;
      set("plan", { state: "done", message: [count === "several" && lessonsIn(lessons.length), missing].filter(Boolean).join(". ") || undefined });
      setItems((all) => all.flatMap((i) => (i.key === "write" ? lessons.map((l) => ({ key: `l-${l.id}`, label: `Writing ${l.title}`, state: "waiting" as const })) : [i])));

      for (const l of lessons) {
        set(`l-${l.id}`, { state: "doing" });
        const written = await props.writeLesson(l.id);
        if (!written.ok) return stop(`l-${l.id}`, written.message);
        // A check that doesn't work isn't lost: it's done again when the lesson is published.
        await props.check("lesson", l.id).catch(() => null);
        set(`l-${l.id}`, { state: "done" });
      }

      if (withTest) {
        set("plan-test", { state: "doing" });
        const test = await props.planTest({
          intent,
          categoryId: null,
          count: 1,
          pool: "test",
          difficulty: null,
          tasks: tasksFor(parts, props.tasks),
          reportTypeId,
          moduleId,
          video: chosenVideo ? { id: chosenVideo.id, transcript } : null,
        });
        if (!test.ok || !test.ids?.length) return stop("plan-test", test.message);
        set("plan-test", { state: "done" });
        set("t", { state: "doing" });
        const written = await props.writeTest(test.ids[0]);
        if (!written.ok) return stop("t", written.message);
        await props.check("scenario", test.ids[0]).catch(() => null);
        set("t", { state: "done" });
      }
      router.push(`/a/${props.slug}/build/training/${moduleId}`);
    } catch {
      setError("The connection was lost.");
      setRunning(false);
    }
  };

  const untouched = intent === "" || EXAMPLES.some((e) => e.intent === intent);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="lesson-intent">What should trainees learn?</Label>
        <Textarea
          id="lesson-intent"
          rows={3}
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          maxLength={MAX_INTENT_CHARS}
          placeholder="Describe the call, the questions it should answer, and what they have to get right."
          disabled={running}
        />
        {untouched && !running && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span id="examples-label">Try an example:</span>
            {EXAMPLES.map((e) => (
              <button
                key={e.name}
                type="button"
                aria-pressed={intent === e.intent}
                onClick={() => fillExample(e)}
                className="rounded-full border bg-card px-2.5 py-1 outline-none hover:bg-accent/40 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-foreground"
              >
                {e.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <CheckTiles legend="What goes in it" tiles={props.tiles} value={parts} onChange={setTicked} disabled={running} className="sm:grid-cols-3" />

      {parts.includes("report") &&
        props.reportTypes.length > 0 &&
        (props.reportTypes.length <= FEW_REPORTS ? (
          <ChoiceGroup legend="Report they write" value={report} onChange={setReport} disabled={running} choices={reportChoices} />
        ) : (
          <div className="max-w-xs space-y-2">
            <Label htmlFor="lesson-report">Report they write</Label>
            <NativeSelect id="lesson-report" value={report} onChange={(e) => setReport(e.target.value)} disabled={running}>
              {reportChoices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        ))}

      {sources.length > 0 && <SourceChooser parts={sources} picks={picks} onChange={setPicks} intent={intent} find={props.find} disabled={running} />}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <ChoiceGroup
          legend="How much"
          value={count}
          onChange={(v) => setCount(v as LessonCount)}
          disabled={running}
          className="sm:grid-cols-2"
          choices={[
            { value: "one", label: "One lesson", hint: "Everything together, 15 to 20 minutes" },
            { value: "several", label: "A few lessons", hint: "3 to 6, for a bigger subject" },
          ]}
        />
        <CheckTiles legend="Afterwards" tiles={[{ value: "test", label: "Add a graded test", hint: "A new call, scored and reviewed" }]} value={extras} onChange={setExtras} disabled={running} className="grid-cols-1" />
      </div>

      {withTest && props.videos.length > 0 && (
        <ChoiceGroup
          legend="What the test is built on"
          value={video}
          onChange={chooseVideo}
          disabled={running}
          choices={[{ value: NO_VIDEO, label: "Written facts", hint: "AI writes the call out" }, ...props.videos.map((v) => ({ value: v.id, label: v.title, hint: "Body-cam footage" }))]}
        />
      )}
      {chosenVideo && (
        <div className="space-y-2">
          <Label htmlFor="lesson-transcript">What happens in the video</Label>
          <Textarea
            id="lesson-transcript"
            rows={4}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Paste the transcript, or describe what happens, in order. AI can't watch video, so it writes the test from this."
            disabled={running}
          />
        </div>
      )}

      {items.length > 0 && <RunProgress items={items} label="Making it" />}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {made && !running && (
        <p className="text-sm">
          What was finished is saved.{" "}
          <Link href={`/a/${props.slug}/build/training/${made}`} className="font-medium underline">
            Open it to finish the rest
          </Link>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="lg" disabled={running || needs !== null} onClick={go}>
          {running ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
          {running ? "Making it…" : `Make the ${count === "one" ? "lesson" : "lessons"}${withTest ? " and test" : ""}`}
        </Button>
        <p className="min-w-60 flex-1 text-xs text-muted-foreground">
          {running ? `This takes ${minutes}. Keep this page open; each part is saved as it's done.` : (needs ?? `Takes ${minutes} and about ${formatUsd(cost)} of AI. Nothing reaches trainees until you publish it.`)}
        </p>
      </div>
    </div>
  );
}
