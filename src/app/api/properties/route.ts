import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { USABLE } from "@/lib/billing";
import { accountForRequest } from "@/lib/domains";

export const dynamic = "force-dynamic";

const CODE = /^[A-HJ-NP-Z2-9]{4}$/;

/**
 * How guests find the property they're staying at. Only properties of running accounts are listed,
 * and on a host's own address only that host's.
 *   ?code=K7PM     the 4-character stay code on the sign
 *   ?q=camden rd   name, town, street or postcode (2+ letters; every word must match)
 *   ?cities=1      towns with properties, for browsing
 *   ?city=Bath     properties in one town
 *   ?all=1         every property (only on a host's own address)
 */
export const GET = handle(async (req: Request) => {
  const params = new URL(req.url).searchParams;
  const here = await accountForRequest(req);
  const s = await db();
  const scope = s`p.active and (a.is_owner or a.plan_status = any(${USABLE})) and ${here ? s`p.account_id = ${here.id}` : s`true`}`;

  if (params.has("code")) {
    const code = (params.get("code") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!CODE.test(code)) return json({ properties: [] });
    const rows = await s`select p.name, p.slug, p.city from properties p join accounts a on a.id = p.account_id where ${scope} and p.code = ${code} limit 1`;
    if (rows.length) return json({ properties: rows });
    // A building's code: the guest then picks their room.
    const [b] = await s<{ name: string; slug: string }[]>`select b.name, b.slug from buildings b join accounts a on a.id = b.account_id
      where b.code = ${code} and (a.is_owner or a.plan_status = any(${USABLE})) and ${here ? s`b.account_id = ${here.id}` : s`true`} limit 1`;
    return json({ properties: [], building: b ?? null });
  }

  if (params.get("cities")) {
    const rows = await s<{ city: string; n: number }[]>`
      select min(trim(p.city)) as city, count(*)::int as n from properties p join accounts a on a.id = p.account_id
      where ${scope} and trim(coalesce(p.city, '')) <> '' group by lower(trim(p.city)) order by n desc, 1 limit 24`;
    const [{ total }] = await s<{ total: number }[]>`select count(*)::int as total from properties p join accounts a on a.id = p.account_id where ${scope}`;
    return json({ cities: rows, total, host: here?.name ?? null });
  }

  const city = (params.get("city") || "").trim();
  if (city) {
    const rows = await s`select p.name, p.slug, p.city from properties p join accounts a on a.id = p.account_id
      where ${scope} and lower(trim(p.city)) = ${city.toLowerCase()} order by p.name limit 60`;
    return json({ properties: rows });
  }

  if (params.get("all") && here) {
    const rows = await s`select p.name, p.slug, p.city from properties p join accounts a on a.id = p.account_id where ${scope} order by p.name limit 60`;
    return json({ properties: rows });
  }

  const q = (params.get("q") || "").trim();
  if (q.length < 2) return json({ properties: [] });
  const words = q.toLowerCase().split(/[\s,]+/).filter(Boolean).slice(0, 5);
  const esc = (w: string) => "%" + w.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const hay = s`lower(p.name || ' ' || coalesce(p.city, '') || ' ' || coalesce(p.address, ''))`;
  const squash = s`replace(lower(coalesce(p.address, '')), ' ', '')`; // so "SW1A1AA" finds "SW1A 1AA"
  const conds = words.map((w) => s`(${hay} like ${esc(w)} or ${squash} like ${esc(w)})`);
  const all = conds.reduce((acc, c) => s`${acc} and ${c}`);
  const nq = q.replace(/\s+/g, "").toLowerCase();
  const rows = await s`
    select p.name, p.slug, p.city from properties p join accounts a on a.id = p.account_id
    where ${scope} and (${all} or ${squash} like ${esc(nq)})
    order by (lower(p.name) like ${q.toLowerCase() + "%"}) desc, p.name limit 12`;
  return json({ properties: rows });
});
