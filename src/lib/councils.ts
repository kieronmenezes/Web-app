import { db } from "@/lib/db";

/**
 * Local council logos for council tax and business rates bills.
 * The council's web address (its logo comes from there) is found from the council named on the bill, or, when
 * the bill doesn't name one, from the property's postcode through GOV.UK's "find your local council" service.
 */

export { isCouncilBill, councilFromName } from "@/lib/council-names";

const COUNCIL_SCHEMA = `create table if not exists council_lookups (
  postcode text primary key,
  name text not null default '',
  domain text not null default '',
  looked_at timestamptz not null default now()
)`;
let ready: Promise<unknown> | null = null;

/**
 * The council for a UK postcode, from GOV.UK (www.gov.uk/api/local-authority). Cached for 90 days, including
 * "not found", so each postcode is only looked up once. Returns null when it can't tell.
 */
export async function councilFromPostcode(postcode: string): Promise<{ name: string; domain: string } | null> {
  const pc = postcode.toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(pc)) return null;
  const s = await db();
  ready ??= s.unsafe(COUNCIL_SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  const [hit] = await s<{ name: string; domain: string }[]>`select name, domain from council_lookups where postcode = ${pc} and looked_at > now() - interval '90 days'`;
  if (hit) return hit.domain ? hit : null;
  let name = "", domain = "";
  try {
    const res = await fetch(`https://www.gov.uk/api/local-authority?postcode=${encodeURIComponent(pc)}`, { signal: AbortSignal.timeout(4000), cache: "no-store" });
    if (res.ok) {
      const j = (await res.json()) as { local_authority?: { name?: string; homepage_url?: string } };
      name = String(j.local_authority?.name ?? "").slice(0, 120);
      const url = String(j.local_authority?.homepage_url ?? "");
      if (/^https?:\/\//.test(url)) domain = new URL(url).hostname.replace(/^www\./, "");
    } else if (res.status !== 404 && res.status !== 400) return null; // try again next time
  } catch { return null; }
  await s`insert into council_lookups (postcode, name, domain) values (${pc}, ${name}, ${domain})
    on conflict (postcode) do update set name = excluded.name, domain = excluded.domain, looked_at = now()`;
  return domain ? { name, domain } : null;
}
