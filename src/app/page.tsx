import Link from "next/link";
import { BookOpenCheckIcon, ClipboardCheckIcon, ScaleIcon } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";

const pillars = [
  {
    icon: BookOpenCheckIcon,
    title: "Learn",
    body: "Lessons on report writing, your agency's forms and procedures, and the statutes and case law that apply.",
  },
  {
    icon: ClipboardCheckIcon,
    title: "Test",
    body: "Body-cam and written scenarios. Write the report, fill out the forms, lay out the procedure, analyze the law.",
  },
  {
    icon: ScaleIcon,
    title: "Review",
    body: "FTOs and instructors score work with highlights and corrections, and trainees are pointed back to what they missed.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-12 px-4 py-12 sm:px-6">
        <section className="max-w-2xl space-y-5">
          <p className="text-sm font-medium text-primary">Law Enforcement Training</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Teach It, Test It, and Know Your Trainees Are Ready
          </h1>
          <p className="text-lg text-muted-foreground text-pretty">
            Elassan gives each agency its own training site, built on its own policy, forms and the law
            it enforces.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/login" className={buttonVariants({ size: "lg" })}>
              Sign in
            </Link>
            {/* A full page load, so the form's bot check is ready there (src/instrumentation-client.ts). */}
            <a href="/request-demo?from=home" className={buttonVariants({ size: "lg", variant: "outline" })}>
              Request a demo
            </a>
          </div>
          <p className="text-sm text-muted-foreground">
            Officers and trainees get access by invitation from their agency. Running training for an agency? Request a
            demo and we&apos;ll show you Elassan with your own policy.
          </p>
        </section>
        <section className="grid gap-4 sm:grid-cols-3">
          {pillars.map(({ icon: Icon, title, body }) => (
            <div key={title} className="rounded-xl border bg-card p-5">
              <Icon className="size-5 text-primary" aria-hidden />
              <h2 className="mt-3 font-medium">{title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{body}</p>
            </div>
          ))}
        </section>
      </main>
      <footer className="mx-auto w-full max-w-5xl px-4 py-6 text-xs text-muted-foreground sm:px-6">
        Training use only. Never enter real case information or criminal justice information.
      </footer>
    </div>
  );
}
