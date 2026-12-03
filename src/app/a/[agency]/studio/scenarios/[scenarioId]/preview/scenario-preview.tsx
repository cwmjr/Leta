"use client";

import { useState } from "react";
import { RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Results } from "@/components/scenario/results";
import { Workspace } from "@/components/scenario/workspace";
import type { LessonForm } from "@/lib/learn/types";
import type { Scenario, ScenarioContent } from "@/lib/scenarios/content";
import type { Scored } from "@/lib/scenarios/score";
import type { FormsMode, PlayableVideo, WorkspaceLibrary } from "@/lib/scenarios/types";
import type { Work } from "@/lib/scenarios/work";
import type { PreviewState } from "../../actions";

type Props = {
  content: ScenarioContent;
  library: WorkspaceLibrary;
  video: PlayableVideo | null;
  answerForms: Record<string, LessonForm>;
  score: (work: Work, formsMode: FormsMode) => Promise<PreviewState>;
  loadForm: (formId: string, versionId: string) => Promise<LessonForm | null>;
};

export function ScenarioPreview({ content, library, video, answerForms, score, loadForm }: Props) {
  const [work, setWork] = useState<Work>({ tasks: {}, notes: [] });
  const [result, setResult] = useState<{ scored: Scored; keys: Scenario["keys"] } | null>(null);
  const [forms, setForms] = useState({ ...answerForms, ...library.loadedForms });
  if (result) {
    return (
      <div className="space-y-6">
        <Button type="button" variant="outline" size="sm" onClick={() => setResult(null)}>
          <RotateCcwIcon aria-hidden />
          Back to the work
        </Button>
        <Results scenario={{ content, keys: result.keys }} work={work} scores={result.scored.scores} feedback={result.scored.feedback} forms={forms} />
      </div>
    );
  }
  return (
    <Workspace
      content={content}
      library={{ ...library, loadedForms: { ...library.loadedForms, ...Object.fromEntries(Object.entries(forms).filter(([v]) => Object.values(work.tasks).some((r) => r.type === "forms" && r.forms.some((f) => f.versionId === v)))) } }}
      video={video}
      initial={work}
      rev={0}
      clock={null}
      handInLabel="Score it"
      loadForm={async (choice) => {
        const form = await loadForm(choice.formId, choice.versionId);
        if (form) setForms((now) => ({ ...now, [form.versionId]: form }));
        return form;
      }}
      handIn={async (done) => {
        const state = await score(done, library.formsMode);
        if (!state.ok || !state.scored || !state.keys) return state;
        setWork(done);
        setResult({ scored: state.scored, keys: state.keys });
        return { ok: true };
      }}
    />
  );
}
