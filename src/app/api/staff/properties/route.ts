import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str, slugify } from "@/lib/http";
import { syncQuantity } from "@/lib/billing";
import { tenantDb } from "@/lib/tenant";
import { channelDb } from "@/lib/channels";
import { coverKeys, pdb, photoUrl } from "@/lib/property-profile-server";
import { repullChannel } from "@/lib/repull";
import { once } from "@/lib/once";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const me = await requireStaff();
  const s = await db();
  const props = await s`select p.* from properties p where p.account_id = ${me.account_id} order by p.active desc, p.name`;
  const ids = props.map((p) => p.id as string);
  const t = await tenantDb(me.account_id);
  const counts = ids.length ? await t<{ property_id: string; recent: number; open: number }[]>`
    select property_id, count(*) filter (where created_at > now() - interval '90 days')::int as recent,
      count(*) filter (where status not in ('fixed','resolved'))::int as open
    from issues where property_id = any(${ids}) group by property_id` : [];
  const byProp = new Map(counts.map((c) => [c.property_id, c]));
  // Which booking platforms each home is on: its calendar links, plus any platform it has had bookings from lately.
  const chans = new Map<string, Set<string>>();
  const next = new Map<string, { check_in: string; guest_name: string | null; channel: string }>();
  if (ids.length) {
    try {
      const c = await channelDb(me.account_id);
      const feeds = await c<{ property_id: string; channel: string }[]>`select distinct property_id, channel from calendar_feeds where property_id = any(${ids})`;
      const used = await c<{ property_id: string; channel: string }[]>`select distinct property_id, channel from bookings where property_id = any(${ids}) and kind = 'booking' and check_out > current_date - 120`;
      // Sites linked through Repull (Airbnb, Booking.com, Vrbo) count as linked even before their first booking.
      const pq = await pdb();
      const linked = (await pq<{ property_id: string; ch: string[] | null }[]>`select property_id, data->'repull'->'channels' as ch from property_profiles where property_id = any(${ids})`)
        .flatMap((r) => (Array.isArray(r.ch) ? r.ch : []).map((x) => ({ property_id: r.property_id, channel: repullChannel(x) })));
      for (const r of [...feeds, ...used, ...linked]) { if (!chans.has(r.property_id)) chans.set(r.property_id, new Set()); chans.get(r.property_id)!.add(r.channel); }
      const up = await c<{ property_id: string; check_in: string; guest_name: string | null; channel: string }[]>`
        select distinct on (property_id) property_id, to_char(check_in, 'YYYY-MM-DD') as check_in, guest_name, channel from bookings
        where property_id = any(${ids}) and kind = 'booking' and check_out > current_date order by property_id, check_in`;
      for (const r of up) next.set(r.property_id, r);
    } catch { /* channel data is a nice-to-have here */ }
  }
  const covers = await coverKeys(ids).catch(() => new Map<string, string>());
  const rows = props.map((p) => ({ cover: covers.has(p.id as string) ? photoUrl(covers.get(p.id as string)!) : null, ...p, recent_issues: byProp.get(p.id as string)?.recent ?? 0, open_issues: byProp.get(p.id as string)?.open ?? 0,
    channels: [...(chans.get(p.id as string) ?? [])], next: next.get(p.id as string) ?? null }));
  const names = new Map(props.map((p) => [p.id as string, p.name as string]));
  const rep = ids.length ? await t<{ property_id: string; category: string; n: number }[]>`
    select property_id, category, count(*)::int as n from issues
    where property_id = any(${ids}) and created_at > now() - interval '30 days' group by property_id, category having count(*) >= 3 order by n desc limit 10` : [];
  const repeats = rep.map((r) => ({ property: names.get(r.property_id) ?? "", category: r.category, n: r.n }));
  return json({ properties: rows, repeats });
});

export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const body = await req.json().catch(() => ({}));
  const name = str(body.name, 120, "Listing name");
  const kind = body.kind === "room" ? "room" : "property";
  const building = kind === "room" ? str(body.building, 120, "Building", false) : "";
  const city = str(body.city, 80, "City", false);
  const address = str(body.address, 200, "Address", false);
  const notes = str(body.notes, 8000, "Notes", false);
  if (kind === "room" && !building) bad("Building is required for a room.");
  const s = await db();
  const { result, repeat } = await once(me.account_id, req.headers.get("idempotency-key") ?? body.requestId, async () => {
    // Without a request key, the same name saved again within 30 seconds is treated as an accidental double submit.
    const [dup] = await s`select * from properties where account_id = ${me.account_id} and lower(name) = lower(${name}) and created_at > now() - interval '30 seconds' limit 1`;
    if (dup) return { property: dup, duplicate: true };
    let slug = slugify(name);
    if ((await s`select 1 from properties where slug = ${slug}`).length) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const [p] = await s`insert into properties (account_id, name, slug, city, address, notes, kind, building) values (${me.account_id}, ${name}, ${slug}, ${city}, ${address}, ${notes}, ${kind}, ${building}) returning *`;
    if (!p) bad("Couldn't add the listing.");
    await syncQuantity(me.account_id, true);
    return { property: p, duplicate: false };
  });
  return json({ property: result.property, duplicate: repeat || result.duplicate }, repeat || result.duplicate ? 200 : 201);
});
