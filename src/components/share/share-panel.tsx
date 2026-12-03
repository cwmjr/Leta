import { isPlatformAdmin } from "@/lib/auth/dal";
import { siteUrl } from "@/lib/env";
import { listShareLinks } from "@/lib/share/links";
import type { Agency } from "@/lib/types";
import { createShareLink, revokeShareLink, type ShareLinkInput } from "@/app/platform/share/actions";
import { NewShareLinkForm, ShareLinkList } from "./share-links";

/** Public links to one module or lesson. Only there for platform admins, and only in the demo agency. */
export async function SharePanel({ agency, target, targetId, published }: { agency: Pick<Agency, "id" | "is_demo">; target: "module" | "lesson"; targetId: string; published: boolean }) {
  if (!agency.is_demo || !(await isPlatformAdmin())) return null;
  const links = (await listShareLinks()).filter((l) => (target === "module" ? l.module_id : l.lesson_id) === targetId);

  async function create(options: Pick<ShareLinkInput, "label" | "expiresOn" | "practiceAi" | "aiDailyLimit">) {
    "use server";
    return createShareLink({ ...options, agencyId: agency.id, target, targetId });
  }
  return (
    <section className="space-y-3" aria-labelledby="share-title">
      <h2 id="share-title" className="text-lg font-semibold">
        Share publicly
      </h2>
      {links.length > 0 && <ShareLinkList links={links} siteUrl={siteUrl()} revoke={revokeShareLink} />}
      <div className="rounded-xl border bg-card p-4">
        <NewShareLinkForm create={create} what={target} published={published} />
      </div>
    </section>
  );
}
