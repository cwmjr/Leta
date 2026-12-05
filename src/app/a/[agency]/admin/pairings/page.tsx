import { redirect } from "next/navigation";

/** Pairings are on the People page now. */
export default async function Page({ params }: PageProps<"/a/[agency]/admin/pairings">) {
  const { agency } = await params;
  redirect(`/a/${agency}/admin/people?show=unpaired`);
}
