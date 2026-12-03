"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};
const format = (value: string, timeZone?: string) => new Date(value).toLocaleDateString("en-US", { dateStyle: "medium", timeZone });

/** A timestamp's date where the reader is. The server only knows UTC, so it's corrected in the browser. */
export function LocalDate({ value }: { value: string }) {
  const text = useSyncExternalStore(
    never,
    () => format(value),
    () => format(value, "UTC"),
  );
  return <time dateTime={value}>{text}</time>;
}
