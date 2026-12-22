"use client";

import { isUnavailable } from "@/lib/unavailable";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2Icon, SendIcon, SparklesIcon, UsersIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { RunProgress, type RunItem } from "@/components/build/run-progress";
import type { PublishState } from "@/lib/compliance/gate";
import type { TaskType } from "@/lib/scenarios/content";
import type { ActionState } from "@/lib/types";
import type { PlanRequest, ScenarioPlanState } from "../../../studio/scenarios/actions";

/** Where a lesson or test stands. "changed": published, with a newer draft not yet published. */
export type PartState = "live" | "draft" | "changed" | "unwritten";
export type Part = { id: string; title: string; state: PartState };

type Props = {
  moduleId: string;
  modulePublished: boolean;
  lessons: Part[];
  tests: Part[];
  canPublish: boolean;
  aiReady: boolean;
  assignHref: string;
  /** For making a test when the topic has none. */
  newTest: { intent: string; tasks: TaskType[]; reportTypeId: string | null };
  writeLesson: (id: string) => Promise<ActionState>;
  writeTest: (id: string) => Promise<ActionState>;
  check: (kind: "lesson" | "scenario", id: string, why: "written" | "publish") => Promise<ActionState>;
  publishLesson: (id: string) => Promise<PublishState>;
  publishTest: (id: string) => Promise<PublishState>;
  publishModule: () => Promise<ActionState>;
  planTest: (input: PlanRequest) => Promise<ScenarioPlanState>;
};

/**
 * The topic's next move, one main button at a time: finish what AI hasn't written, publish what's waiting, then
 * assign. A test is there to add beside it, until there is one. Each runs from this page, part by part, showing how
 * each goes.
 */
export function TopicActions(p: Props) {
  const router = useRouter();
  const [items, setItems] = useState<RunItem[]>([]);
  const [running, setRunning] = useState<string | null>(null);
  const set = (key: string, change: Partial<RunItem>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i)));

  const unwritten = [...p.lessons.filter((l) => l.state === "unwritten").map((l) => ({ ...l, kind: "lesson" as const })), ...p.tests.filter((t) => t.state === "unwritten").map((t) => ({ ...t, kind: "scenario" as const }))];
  const toPublish = [...p.lessons.filter((l) => l.state === "draft" || l.state === "changed").map((l) => ({ ...l, kind: "lesson" as const })), ...p.tests.filter((t) => t.state === "draft" || t.state === "changed").map((t) => ({ ...t, kind: "scenario" as const }))];
  const allLive = p.modulePublished && p.lessons.length > 0 && p.lessons.every((l) => l.state === "live") && p.tests.every((t) => t.state === "live");

  const run = async (name: string, list: RunItem[], work: () => Promise<void>) => {
    setRunning(name);
    setItems(list);
    try {
      await work();
    } catch {
      setItems((all) => [...all, { key: "lost", label: "The connection was lost. Reload the page to see what was finished.", state: "failed" }]);
    }
    setRunning(null);
    router.refresh();
  };

  const finishWriting = () =>
    run(
      "write",
      unwritten.map((x) => ({ key: x.id, label: `Writing ${x.kind === "lesson" ? "" : "the test: "}${x.title}`, state: "waiting" })),
      async () => {
        for (const x of unwritten) {
          set(x.id, { state: "doing" });
          const done = await (x.kind === "lesson" ? p.writeLesson(x.id) : p.writeTest(x.id));
          if (!done.ok) return set(x.id, { state: "failed", message: done.message });
          await p.check(x.kind, x.id, "written").catch(() => null);
          set(x.id, { state: "done" });
        }
      },
    );

  const makeTest = () =>
    run(
      "test",
      [
        { key: "plan", label: "Planning the test", state: "doing" },
        { key: "write", label: "Writing it", state: "waiting" },
      ],
      async () => {
        const planned = await p.planTest({ intent: p.newTest.intent, categoryId: null, count: 1, pool: "test", difficulty: null, tasks: p.newTest.tasks, reportTypeId: p.newTest.reportTypeId, moduleId: p.moduleId, video: null });
        const id = planned.ids?.[0];
        if (!planned.ok || !id) return set("plan", { state: "failed", message: planned.message });
        set("plan", { state: "done" });
        set("write", { state: "doing" });
        const written = await p.writeTest(id);
        if (!written.ok) return set("write", { state: "failed", message: written.message });
        await p.check("scenario", id, "written").catch(() => null);
        set("write", { state: "done" });
      },
    );

  // Each the way its own page publishes it: checked first if it hasn't been, and left as a draft when something
  // serious is open, since only a person can decide about that.
  const publish = () =>
    run(
      "publish",
      [...toPublish.map((x) => ({ key: x.id, label: `Publishing ${x.kind === "lesson" ? "" : "the test: "}${x.title}`, state: "waiting" as const })), ...(p.modulePublished ? [] : [{ key: "module", label: "Publishing the topic", state: "waiting" as const }])],
      async () => {
        let lessonsLive = p.lessons.some((l) => l.state === "live" || l.state === "changed");
        for (const x of toPublish) {
          set(x.id, { state: "doing" });
          const go = () => (x.kind === "lesson" ? p.publishLesson(x.id) : p.publishTest(x.id));
          let result = await go();
          if (!result.ok && result.needs === "check") {
            const checked = await p.check(x.kind, x.id, "publish");
            if (!checked.ok) {
              set(x.id, { state: "failed", message: `${checked.message ?? "It couldn't be checked against your law and policy."} Open it to publish it with a reason.` });
              continue;
            }
            result = await go();
          }
          if (result.ok) {
            if (x.kind === "lesson") lessonsLive = true;
            set(x.id, { state: "done" });
          } else set(x.id, { state: "failed", message: result.needs === "reason" ? `${result.message} Open it to decide.` : result.message });
          if (!result.ok && isUnavailable(result.message)) break;
        }
        if (!p.modulePublished) {
          if (!lessonsLive) return set("module", { state: "failed", message: "No lesson was published, so the topic stays a draft." });
          set("module", { state: "doing" });
          const done = await p.publishModule();
          set("module", done.ok ? { state: "done" } : { state: "failed", message: done.message });
        }
      },
    );

  return (
    <div className="space-y-4">
      {items.length > 0 && <RunProgress items={items} label="Progress" />}
      <div className="flex flex-wrap items-center gap-3">
        {allLive ? (
          <Link href={p.assignHref} className={buttonVariants({ size: "lg" })}>
            <UsersIcon aria-hidden />
            Assign to trainees
          </Link>
        ) : unwritten.length > 0 && p.aiReady ? (
          <Button size="lg" disabled={running !== null} onClick={finishWriting}>
            {running === "write" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            {running === "write" ? "Writing…" : `Finish writing it for me (${unwritten.length} left)`}
          </Button>
        ) : toPublish.length > 0 || !p.modulePublished ? (
          p.canPublish ? (
            <Button size="lg" disabled={running !== null || (toPublish.length === 0 && !p.lessons.some((l) => l.state === "live"))} onClick={publish}>
              {running === "publish" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
              {running === "publish" ? "Publishing…" : `Publish the ${p.lessons.length === 1 ? "lesson" : "lessons"}${p.tests.length ? " and test" : ""}`}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">An agency admin reads and publishes it.</p>
          )
        ) : null}
        {p.tests.length === 0 && unwritten.length === 0 && p.lessons.length > 0 && p.aiReady && (
          <Button size="lg" variant="outline" disabled={running !== null} onClick={makeTest}>
            {running === "test" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            {running === "test" ? "Making the test…" : "Add a graded test"}
          </Button>
        )}
      </div>
      {!allLive && (
        <p className="text-xs text-muted-foreground">
          {unwritten.length > 0
            ? "Some parts aren't written yet."
            : "Read it first: open each part below. Publishing checks it against your law and policy, and a part with a serious finding stays a draft for you to decide."}
        </p>
      )}
    </div>
  );
}
