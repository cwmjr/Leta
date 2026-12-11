import { Suspense } from "react";
import { ResultsNav } from "@/components/shell/results-nav";
import { requireMembership } from "@/lib/tenant/guards";

export default function TraineesLayout({ children, params }: LayoutProps<"/a/[agency]/trainees">) {
  return (
    <div>
      <Suspense fallback={<div className="mb-6 h-9" />}>
        <TraineesNav params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function TraineesNav({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  await requireMembership(agency, ["admin", "fto"]);
  return <ResultsNav slug={agency} />;
}
