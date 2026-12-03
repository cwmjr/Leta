"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};
const format = (value: string, time: boolean, timeZone?: string) => new Date(value).toLocaleString("en-US", { dateStyle: "medium", ...(time && { timeStyle: "short" }), timeZone });

/** A timestamp's date (and time) where the reader is. The server only knows UTC, so it's corrected in the browser. */
export function LocalDate({ value, time = false }: { value: string; time?: boolean }) {
  const text = useSyncExternalStore(
    never,
    () => format(value, time),
    () => format(value, time, "UTC"),
  );
  return <time dateTime={value}>{text}</time>;
}
