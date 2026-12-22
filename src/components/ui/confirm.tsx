"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Button } from "@/components/ui/button";

export type ConfirmAsk = {
  /** The question, naming what happens: "Discard this draft?" */
  title: string;
  /** What follows from it, if that isn't obvious. */
  body?: React.ReactNode;
  /** The button that goes ahead, saying what it does: "Discard draft". */
  confirm: string;
  /** The button that doesn't. */
  cancel?: string;
  /** Deletes or loses something. */
  destructive?: boolean;
};
type Pending = ConfirmAsk & { resolve: (yes: boolean) => void };

/** Splits "Unpublish this module? Trainees won't see it…" into its question and the rest. */
export function splitQuestion(text: string): { title: string; body?: string } {
  const i = text.indexOf("?");
  if (i < 0 || i === text.length - 1) return { title: text };
  return { title: text.slice(0, i + 1), body: text.slice(i + 1).trim() || undefined };
}

const ConfirmContext = createContext<(ask: ConfirmAsk) => Promise<boolean>>(async (ask) => window.confirm([ask.title, ask.body].filter((x) => typeof x === "string").join(" ")));

/** Asks before something that can't easily be taken back. Resolves true when they go ahead. */
export const useConfirm = () => useContext(ConfirmContext);

/** One dialog for the whole app, with buttons that say what they do. */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  // Kept while the dialog closes, so its words don't vanish mid-animation.
  const [shown, setShown] = useState<ConfirmAsk | null>(null);

  const confirm = useCallback(
    (ask: ConfirmAsk) =>
      new Promise<boolean>((resolve) => {
        setShown(ask);
        setPending({ ...ask, resolve });
      }),
    [],
  );
  const close = (yes: boolean) => {
    pending?.resolve(yes);
    setPending(null);
  };

  return (
    <ConfirmContext value={confirm}>
      {children}
      <AlertDialog.Root open={pending !== null} onOpenChange={(open) => !open && close(false)}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
          <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 grid w-full grid-cols-[minmax(0,1fr)] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-md data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <div className="flex min-w-0 flex-col gap-2 wrap-anywhere">
              <AlertDialog.Title className="font-heading text-base leading-snug font-medium">{shown?.title}</AlertDialog.Title>
              {shown?.body && <AlertDialog.Description className="text-sm text-muted-foreground">{shown.body}</AlertDialog.Description>}
            </div>
            <div className="-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => close(false)}>
                {shown?.cancel ?? "Cancel"}
              </Button>
              <Button variant={shown?.destructive ? "destructive" : "default"} onClick={() => close(true)}>
                {shown?.confirm}
              </Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </ConfirmContext>
  );
}
