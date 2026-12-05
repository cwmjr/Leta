"use client";

import { ErrorMessage } from "@/components/shell/problem";

export default function RootError(props: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-16">
      <ErrorMessage {...props} />
    </main>
  );
}
