import { Suspense } from "react";
import { AdminNav } from "./admin-nav";

export default function AdminLayout({ children, params }: LayoutProps<"/a/[agency]/admin">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<div className="h-9" />}>
        <Nav params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function Nav({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  return <AdminNav base={`/a/${agency}/admin`} />;
}
