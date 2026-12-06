import type { Metadata } from "next";
import { NotFoundMessage } from "@/components/shell/problem";

export const metadata: Metadata = { title: "Page Not Found" };

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-16">
      <NotFoundMessage />
    </main>
  );
}
