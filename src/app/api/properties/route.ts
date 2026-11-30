import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { USABLE } from "@/lib/billing";
import { accountForRequest } from "@/lib/domains";

export const dynamic = "force-dynamic";

/** Guests search for the property they're staying at (2+ letters). Only properties of running accounts are listed. */
export const GET = handle(async (req: Request) => {
  const q = (new URL(req.url).searchParams.get("q") || "").trim();
  if (q.length < 2) return json({ properties: [] });
  const here = await accountForRequest(req); // on a host's own address, only their properties
  const s = await db();
  const like = "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const rows = await s`
    select p.name, p.slug, p.city from properties p join accounts a on a.id = p.account_id
    where p.active and (a.is_owner or a.plan_status = any(${USABLE})) and (p.name ilike ${like} or p.city ilike ${like} or p.address ilike ${like})
      and ${here ? s`p.account_id = ${here.id}` : s`true`}
    order by p.name limit 10`;
  return json({ properties: rows });
});
