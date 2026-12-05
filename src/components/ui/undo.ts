"use client";

import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";

type Later = {
  /** What the toast says: "Comment deleted." */
  message: string;
  /** Takes it off the screen straight away. */
  hide: () => void;
  /** Puts it back when they undo. */
  restore: () => void;
  /** Deletes it for good, once the chance to undo has passed. */
  commit: () => void;
};

/**
 * Deletes something small after a few seconds, with Undo in the meantime, instead of asking first.
 * Anything still waiting when the page goes away is deleted then.
 */
export function useDeleteLater() {
  const waiting = useRef(new Map<string, () => void>());
  useEffect(() => {
    const all = waiting.current;
    return () => {
      for (const go of all.values()) go();
      all.clear();
    };
  }, []);
  return useCallback((id: string, { message, hide, restore, commit }: Later) => {
    let settled = false;
    const go = () => {
      if (settled) return;
      settled = true;
      waiting.current.delete(id);
      commit();
    };
    hide();
    waiting.current.set(id, go);
    toast(message, {
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          settled = true;
          waiting.current.delete(id);
          restore();
        },
      },
      onAutoClose: go,
      onDismiss: go,
    });
  }, []);
}
