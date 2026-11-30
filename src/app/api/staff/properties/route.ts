import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str, slugify } from "@/lib/http";
import { syncQuantity } from "@/lib/billing";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const me = await requireStaff();
  const s = await db();
  const rows = await s`
    select p.*, (select count(*)::int from issues i where i.property_id = p.id and i.created_at > now() - interval '90 days') as recent_issues,
      (select count(*)::int from issues i where i.property_id = p.id and i.status not in ('fixed','resolved')) as open_issues
    from properties p where p.account_id = ${me.account_id} order by p.active desc, p.name`;
  const repeats = await s`
    select p.name as property, i.category, count(*)::int as n from issues i join properties p on p.id = i.property_id
    where p.account_id = ${me.account_id} and i.created_at > now() - interval '30 days' group by p.name, i.category having count(*) >= 3 order by n desc limit 10`;
  return json({ properties: rows, repeats });
});

export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const body = await req.json().catch(() => ({}));
  const name = str(body.name, 120, "Property name");
  const city = str(body.city, 80, "City", false);
  const address = str(body.address, 200, "Address", false);
  const notes = str(body.notes, 8000, "Notes", false);
  const s = await db();
  let slug = slugify(name);
  if ((await s`select 1 from properties where slug = ${slug}`).length) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  const [p] = await s`insert into properties (account_id, name, slug, city, address, notes) values (${me.account_id}, ${name}, ${slug}, ${city}, ${address}, ${notes}) returning *`;
  if (!p) bad("Couldn't add the property.");
  await syncQuantity(me.account_id);
  return json({ property: p }, 201);
});
