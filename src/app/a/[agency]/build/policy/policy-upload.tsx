"use client";

import { UploadDocumentForm } from "@/app/a/[agency]/admin/library/documents/upload-document";
import type { DocumentInput } from "@/app/a/[agency]/admin/library/documents/actions";
import type { SetUpState } from "@/app/a/[agency]/admin/library/proposal-actions";
import { runSetUp } from "@/components/build/set-up";
import type { StandardsDocType } from "@/lib/library/types";
import type { ActionState } from "@/lib/types";

type Props = {
  agencyId: string;
  docType: StandardsDocType;
  label: string;
  record: (input: DocumentInput) => Promise<ActionState>;
  index: (id: string) => Promise<ActionState>;
  /** Missing when AI isn't connected. */
  ai?: { doing: string; steps: ((id: string) => Promise<ActionState>)[] };
  /** AI sets up the library from it instead, a few parts of the document at a time. */
  setUp?: (id: string) => Promise<SetUpState>;
};

/**
 * Uploads a document, reads it, then has AI work from it, one request after another so a long manual doesn't run
 * out of time. What AI did is said at the end.
 */
export function UploadAndSetUp({ agencyId, docType, label, record, index, ai, setUp }: Props) {
  return (
    <UploadDocumentForm
      agencyId={agencyId}
      docType={docType}
      label={label}
      record={record}
      index={index}
      after={
        setUp ? { doing: "AI is setting up your library…", run: (id, say) => runSetUp(setUp, id, say) } : ai && {
          doing: ai.doing,
          run: async (id) => {
            const said: string[] = [];
            for (const step of ai.steps) {
              const result = await step(id);
              if (result.message) said.push(result.message);
              if (!result.ok) return { ok: false, message: said.join(" ") };
            }
            return { ok: true, message: said.join(" ") };
          },
        }
      }
    />
  );
}
