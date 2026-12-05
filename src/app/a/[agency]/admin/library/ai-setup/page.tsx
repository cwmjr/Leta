import { redirect } from "next/navigation";

/** AI setup lives on the Library overview now, and its suggestions on the pages they belong to. */
export default async function AiSetupPage({ params }: PageProps<"/a/[agency]/admin/library/ai-setup">) {
  const { agency } = await params;
  redirect(`/a/${agency}/admin/library#ai-setup-title`);
}
