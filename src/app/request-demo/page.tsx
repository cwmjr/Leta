import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CheckIcon } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { requestDemo } from "./actions";
import { RequestDemoForm } from "./request-form";

export const metadata: Metadata = {
  title: "Request a Demo",
  description: "See Elassan with your agency's own policy, forms and state law.",
};

const POINTS = [
  "Lessons built from your own policy manual, forms and state law",
  "Body-cam and written scenarios your FTOs score, with AI suggesting scores",
  "Every lesson checked against your law and policy before trainees see it",
];

export default function RequestDemoPage({ searchParams }: PageProps<"/request-demo">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
        <Link href="/" aria-label="Elassan home">
          <Logo />
        </Link>
        <Link href="/login" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          Sign in
        </Link>
      </header>
      <main className="mx-auto grid w-full max-w-5xl flex-1 items-start gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_1.2fr]">
        <section className="space-y-5">
          <p className="text-sm font-medium text-primary">For agencies</p>
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">See Elassan With Your Own Policy</h1>
          <p className="text-muted-foreground text-pretty">
            Tell us about your agency and we&apos;ll set up a demo for you and your training staff, and answer your questions.
          </p>
          <ul className="space-y-2 text-sm">
            {POINTS.map((p) => (
              <li key={p} className="flex gap-2">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                {p}
              </li>
            ))}
          </ul>
        </section>
        <Suspense fallback={<Skeleton className="h-[34rem] w-full rounded-xl" />}>
          <Form searchParams={searchParams} />
        </Suspense>
      </main>
      <footer className="mx-auto w-full max-w-5xl px-4 py-6 text-xs text-muted-foreground sm:px-6">
        Training use only. Never enter real case information or criminal justice information.
      </footer>
    </div>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/request-demo">, "searchParams">) {
  const { from, link } = await searchParams;
  const source = from === "home" || from === "share" ? from : "direct";
  return <RequestDemoForm action={requestDemo} source={source} link={source === "share" && typeof link === "string" ? link : null} />;
}
