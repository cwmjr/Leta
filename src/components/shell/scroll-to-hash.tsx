"use client";

import { useEffect } from "react";

/**
 * Brings the element the address's #fragment names into view, and focuses it, once it's on the
 * page. Next scrolls to the fragment as soon as the route appears, which is before anything
 * streamed in behind a Suspense boundary has arrived, so place this beside that content.
 */
export function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    // A page Next keeps hidden can hold the same id, so take the one that's showing.
    const target = [...document.querySelectorAll<HTMLElement>(`[id="${CSS.escape(id)}"]`)].find((el) => el.getClientRects().length > 0);
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    target.focus({ preventScroll: true });
  }, []);
  return null;
}
