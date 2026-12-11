import { redirect } from "next/navigation";

/** Practice is on the Learn page now, under the lessons. */
export default async function PracticePage({ params }: PageProps<"/a/[agency]/practice">) {
  const { agency } = await params;
  redirect(`/a/${agency}/learn#practice`);
}
