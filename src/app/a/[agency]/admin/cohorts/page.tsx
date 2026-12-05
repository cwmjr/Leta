import { redirect } from "next/navigation";

/** Cohorts are on the People page now. */
export default async function Page({ params }: PageProps<"/a/[agency]/admin/cohorts">) {
  const { agency } = await params;
  redirect(`/a/${agency}/admin/people`);
}
