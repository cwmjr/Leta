import "server-only";
import { z } from "zod";
import { joinOpinions, opinionHtmlToText } from "./opinion-text";

// Imports a decision from CourtListener (Free Law Project) by its citation. Only the citation is
// sent. Every request needs a free account's token, limited to 5 requests a minute, so an import
// uses at most four.
// Docs: https://www.courtlistener.com/help/api/rest/

const BASE = "https://www.courtlistener.com/api/rest/v4";
const TIMEOUT_MS = 20_000;

export const isCourtListenerConfigured = () => Boolean(process.env.COURTLISTENER_API_TOKEN);

export class CourtListenerError extends Error {
  readonly name = "CourtListenerError";
}

async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = process.env.COURTLISTENER_API_TOKEN;
  if (!token) throw new CourtListenerError("Importing from CourtListener isn't set up on this server. Upload or paste the opinion instead.");
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { ...init.headers, Accept: "application/json", Authorization: `Token ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    console.error("CourtListener request failed", error);
    throw new CourtListenerError("CourtListener didn't answer. Try again in a minute, or upload or paste the opinion.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new CourtListenerError("CourtListener refused this server's token. Ask your platform administrator to check it.");
  }
  if (response.status === 429) throw new CourtListenerError("CourtListener's request limit was reached. Wait a minute and try again.");
  if (!response.ok) {
    console.error("CourtListener answered", response.status, path);
    throw new CourtListenerError("CourtListener couldn't complete that request. Try again later, or upload or paste the opinion.");
  }
  return response.json();
}

const clusterSchema = z.object({
  id: z.number().int().positive(),
  case_name: z.string().catch(""),
  case_name_full: z.string().catch(""),
  date_filed: z.string().nullish().catch(null),
  absolute_url: z.string().nullish().catch(null),
  docket: z.union([z.string(), z.number()]).nullish().catch(null),
  docket_id: z.number().nullish().catch(null),
  citations: z
    .array(z.object({ volume: z.union([z.string(), z.number()]), reporter: z.string(), page: z.union([z.string(), z.number()]) }))
    .catch([]),
});
const lookupSchema = z.array(
  z.object({ citation: z.string(), status: z.number(), error_message: z.string().catch(""), clusters: z.array(clusterSchema).catch([]) }),
);
const opinionsSchema = z.object({
  results: z.array(
    z.object({
      type: z.string().catch(""),
      author_str: z.string().nullish().catch(null),
      html_with_citations: z.string().nullish().catch(null),
      plain_text: z.string().nullish().catch(null),
    }),
  ),
});

export type CaseMatch = { clusterId: number; name: string; citations: string[]; decidedOn: string | null; url: string | null; docketId: number | null };

/** Decisions with this citation: usually one, more when a page holds several short decisions. */
export async function lookupCitation(citation: string): Promise<CaseMatch[]> {
  const raw = await request("/citation-lookup/", { method: "POST", body: new URLSearchParams({ text: citation }) });
  const parsed = lookupSchema.safeParse(raw);
  if (!parsed.success) {
    console.error("Unexpected CourtListener lookup response", parsed.error.message);
    throw new CourtListenerError("CourtListener's answer couldn't be read. Upload or paste the opinion instead.");
  }
  const hit = parsed.data[0];
  if (!hit) throw new CourtListenerError(`"${citation}" doesn't look like a case citation. Use volume, reporter and page, such as 392 U.S. 1.`);
  return hit.clusters.map((c) => {
    const docket = c.docket_id ?? (typeof c.docket === "number" ? c.docket : Number(/\/dockets\/(\d+)/.exec(String(c.docket ?? ""))?.[1]));
    return {
      clusterId: c.id,
      name: (c.case_name || c.case_name_full).trim(),
      citations: c.citations.map((x) => `${x.volume} ${x.reporter} ${x.page}`),
      decidedOn: /^\d{4}-\d{2}-\d{2}$/.test(c.date_filed ?? "") ? c.date_filed! : null,
      url: c.absolute_url?.startsWith("/") ? `https://www.courtlistener.com${c.absolute_url}` : null,
      docketId: Number.isInteger(docket) && docket > 0 ? docket : null,
    };
  });
}

/** The text of a decision: every opinion in it, the main one first. */
export async function fetchOpinionText(clusterId: number): Promise<string> {
  const fields = "type,author_str,html_with_citations,plain_text";
  const parsed = opinionsSchema.safeParse(await request(`/opinions/?cluster__id=${clusterId}&fields=${fields}`));
  if (!parsed.success) {
    console.error("Unexpected CourtListener opinions response", parsed.error.message);
    throw new CourtListenerError("CourtListener's answer couldn't be read. Upload or paste the opinion instead.");
  }
  const text = joinOpinions(
    parsed.data.results.map((o) => ({
      type: o.type,
      author: (o.author_str ?? "").trim(),
      text: o.html_with_citations ? opinionHtmlToText(o.html_with_citations) : (o.plain_text ?? ""),
    })),
  );
  if (text.length < 200) throw new CourtListenerError("CourtListener has this case but not its text. Upload or paste the opinion instead.");
  return text;
}

/** The deciding court's name, or "" when it can't be found: the admin can fill it in. */
export async function fetchCourtName(docketId: number | null): Promise<string> {
  if (!docketId) return "";
  try {
    const { court_id: courtId } = z.object({ court_id: z.string().regex(/^[a-z0-9]+$/i) }).parse(await request(`/dockets/${docketId}/?fields=court_id`));
    const court = z.object({ full_name: z.string() }).parse(await request(`/courts/${courtId}/?fields=full_name`));
    return court.full_name.trim().slice(0, 160);
  } catch (error) {
    console.error("Couldn't read the court's name", error);
    return "";
  }
}
