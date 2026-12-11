"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RunProgress, type RunItem } from "@/components/build/run-progress";
import { ChoiceGroup } from "@/components/forms/choice-group";
import type { TaskType } from "@/lib/scenarios/content";
import type { ActionState } from "@/lib/types";
import type { PlanState, WriteState } from "../../studio/actions";
import type { PlanRequest, ScenarioPlanState, ScenarioWriteState } from "../../studio/scenarios/actions";

type Props = {
  slug: string;
  /** Footage AI may work from, with the notes on it. */
  videos: { id: string; title: string; notes: string }[];
  reportTypes: { id: string; name: string }[];
  /** What a test can ask of trainees here, besides a report: questions always, the law, forms and procedures when there are some. */
  tasks: TaskType[];
  cost: string;
  plan: (input: { intent: string; categoryId: string | null }) => Promise<PlanState>;
  planTest: (input: PlanRequest) => Promise<ScenarioPlanState>;
  parts: (moduleId: string) => Promise<{ lessons: { id: string; title: string }[]; tests: { id: string; title: string }[] }>;
  writeLesson: (lessonId: string) => Promise<WriteState>;
  writeTest: (scenarioId: string) => Promise<ScenarioWriteState>;
  check: (kind: "lesson" | "scenario", id: string) => Promise<ActionState>;
};

const NO_VIDEO = "none";
const NO_REPORT = "none";

/**
 * Says once what to teach; AI plans the topic's lessons and a test to match, then writes each, checking each against
 * the agency's law and policy, from this page, so every part is saved as it's done. Then the topic opens to review.
 */
export function CreateTopic(props: Props) {
  const router = useRouter();
  const [intent, setIntent] = useState("");
  const [video, setVideo] = useState(NO_VIDEO);
  const [transcript, setTranscript] = useState("");
  const [report, setReport] = useState(props.reportTypes[0]?.id ?? NO_REPORT);
  const [items, setItems] = useState<RunItem[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);

  const set = (key: string, change: Partial<RunItem>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i)));
  const chosenVideo = props.videos.find((v) => v.id === video);
  // Footage starts with the notes already kept on it, to add to or replace.
  const chooseVideo = (id: string) => {
    setVideo(id);
    setTranscript(props.videos.find((v) => v.id === id)?.notes ?? "");
  };

  const go = async () => {
    setError(null);
    setRunning(true);
    setMade(null);
    setItems([
      { key: "plan", label: "Planning the lessons", state: "doing" },
      { key: "plan-test", label: "Planning the test", state: "waiting" },
      { key: "write", label: "Writing each lesson and the test", state: "waiting" },
    ]);
    const stop = (key: string, message?: string) => {
      set(key, { state: "failed", message: message ?? "That didn't work." });
      setError(message ?? "That didn't work.");
      setRunning(false);
    };
    try {
      const planned = await props.plan({ intent, categoryId: null });
      if (!planned.ok || !planned.moduleId) return stop("plan", planned.message);
      const moduleId = planned.moduleId;
      setMade(moduleId);
      set("plan", { state: "done", message: `${planned.lessons} ${planned.lessons === 1 ? "lesson" : "lessons"}` });
      set("plan-test", { state: "doing" });

      const tasks: TaskType[] = [...(report !== NO_REPORT ? (["report"] as TaskType[]) : []), ...props.tasks];
      const test = await props.planTest({
        intent,
        categoryId: null,
        count: 1,
        pool: "test",
        difficulty: null,
        tasks,
        reportTypeId: report !== NO_REPORT ? report : null,
        moduleId,
        video: chosenVideo ? { id: chosenVideo.id, transcript } : null,
      });
      if (!test.ok || !test.ids?.length) return stop("plan-test", test.message);
      set("plan-test", { state: "done" });

      const { lessons } = await props.parts(moduleId);
      setItems((all) => [
        ...all.filter((i) => i.key !== "write"),
        ...lessons.map((l, i) => ({ key: `l-${l.id}`, label: `Writing lesson ${i + 1}: ${l.title}`, state: "waiting" as const })),
        { key: "t", label: "Writing the test", state: "waiting" as const },
      ]);
      for (const l of lessons) {
        set(`l-${l.id}`, { state: "doing" });
        const written = await props.writeLesson(l.id);
        if (!written.ok) return stop(`l-${l.id}`, written.message);
        // A check that doesn't work isn't lost: it's done again when the lesson is published.
        await props.check("lesson", l.id).catch(() => null);
        set(`l-${l.id}`, { state: "done" });
      }
      set("t", { state: "doing" });
      const wroteTest = await props.writeTest(test.ids[0]);
      if (!wroteTest.ok) return stop("t", wroteTest.message);
      await props.check("scenario", test.ids[0]).catch(() => null);
      set("t", { state: "done" });
      router.push(`/a/${props.slug}/build/training/${moduleId}`);
    } catch {
      setError("The connection was lost. What was finished is saved; open the topic to finish the rest.");
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="topic-intent">What should trainees learn, and be tested on?</Label>
        <Textarea
          id="topic-intent"
          rows={3}
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          placeholder="Impounding a vehicle: when we can, the inventory, the storage form, and writing it up."
          disabled={running}
        />
      </div>

      <ChoiceGroup
        legend="What the test is built on"
        value={video}
        onChange={chooseVideo}
        disabled={running}
        choices={[{ value: NO_VIDEO, label: "Written facts", hint: "AI writes the call out" }, ...props.videos.slice(0, 5).map((v) => ({ value: v.id, label: v.title, hint: "Body-cam footage" }))]}
      />
      {chosenVideo && (
        <div className="space-y-2">
          <Label htmlFor="topic-transcript">What happens in the video</Label>
          <Textarea
            id="topic-transcript"
            rows={4}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Paste the transcript, or describe what happens, in order. AI can't watch video, so it writes the test from this."
            disabled={running}
          />
        </div>
      )}

      {props.reportTypes.length > 0 && (
        <ChoiceGroup
          legend="Report trainees write"
          value={report}
          onChange={setReport}
          disabled={running}
          choices={[...props.reportTypes.slice(0, 5).map((t) => ({ value: t.id, label: t.name })), { value: NO_REPORT, label: "No report", hint: "Questions and the law only" }]}
        />
      )}

      {items.length > 0 && <RunProgress items={items} label="Making the topic" />}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
          {made && (
            <>
              {" "}
              <Link href={`/a/${props.slug}/build/training/${made}`} className="font-medium underline">
                Open the topic
              </Link>
            </>
          )}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="lg" disabled={running || intent.trim().length < 10 || (!!chosenVideo && transcript.trim().length < 40)} onClick={go}>
          {running ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
          {running ? "Making the lessons and test…" : "Make the lessons and test"}
        </Button>
        <p className="min-w-60 flex-1 text-xs text-muted-foreground">
          {running ? "This takes ten to twenty minutes. Keep this page open; each part is saved as it's done." : `${props.cost} Nothing reaches trainees until you publish it.`}
        </p>
      </div>
    </div>
  );
}
