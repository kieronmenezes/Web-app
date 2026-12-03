import { requireStaff } from "@/lib/auth";
import { handle, json, bad, slugify } from "@/lib/http";
import { db } from "@/lib/db";
import { syncQuantity } from "@/lib/billing";
import { obDb, getOnboarding, answersOf, logEvent } from "@/lib/onboarding";

export const dynamic = "force-dynamic";

/** Adds the onboarded home to the host's properties (or links it to one that already exists). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  const t = await obDb(me.account_id);
  const o = await getOnboarding(t, id);
  const b = await req.json().catch(() => ({}));
  const s = await db();
  let pid = o.property_id;
  if (b.propertyId) {
    const [p] = await s<{ id: string }[]>`select id from properties where id = ${String(b.propertyId)} and account_id = ${me.account_id}`;
    if (!p) bad("That property wasn't found.");
    pid = p.id;
  }
  let created = false;
  if (!pid) {
    const details = (await answersOf(t, id)).find((a) => a.item_key === "details")?.data ?? {};
    const address = String(details.address || o.address || "").slice(0, 200);
    let slug = slugify(o.name);
    if ((await s`select 1 from properties where slug = ${slug}`).length) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const [p] = await s<{ id: string }[]>`insert into properties (account_id, name, slug, city, address, notes)
      values (${me.account_id}, ${o.name}, ${slug}, ${o.city}, ${[address, o.postcode].filter(Boolean).join(", ")}, ${String(details.notes || "").slice(0, 8000)}) returning id`;
    pid = p.id; created = true;
    await syncQuantity(me.account_id);
  }
  await t`update onboardings set property_id = ${pid}, status = 'live', live_at = coalesce(live_at, now()), updated_at = now() where id = ${id}`;
  await logEvent(t, id, me.name, created ? "Added to your properties: it's live" : "Linked to an existing property: it's live");
  return json({ propertyId: pid, created });
});
