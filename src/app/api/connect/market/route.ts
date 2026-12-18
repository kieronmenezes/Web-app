import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { cdb, requireProfile, publicProfiles, stripProfile, anonProfile, REVEALED, homePhotos, publicListing, freeHomes, sameCity, LISTING_COLS, type Listing } from "@/lib/connect";

export const dynamic = "force-dynamic";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Bookings other hosts are passing on, with which of your homes are free for each.
 *   ?city=   ?from= ?to= (stays inside these dates)   ?guests=   ?match=1 (only ones your homes can take)
 */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  const q = new URL(req.url).searchParams;
  const s = await cdb();
  const city = (q.get("city") ?? "").trim().toLowerCase();
  const from = DATE.test(q.get("from") ?? "") ? q.get("from")! : null, to = DATE.test(q.get("to") ?? "") ? q.get("to")! : null;
  const guests = Number(q.get("guests")) || 0;
  const esc = (w: string) => "%" + w.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const rows = await s<Listing[]>`
    select ${LISTING_COLS(s)} from connect_listings l join connect_profiles p on p.account_id = l.account_id and not p.suspended
    where l.status = 'open' and l.check_in >= current_date and l.account_id <> ${me.account_id}
      ${city ? s`and (lower(l.city) like ${esc(city)} or lower(l.area) like ${esc(city)})` : s``}
      ${from ? s`and l.check_in >= ${from}` : s``} ${to ? s`and l.check_out <= ${to}` : s``}
      ${guests ? s`and l.adults + l.children <= ${guests}` : s``}
    order by l.check_in limit 200`;
  const ids = rows.map((r) => r.id);
  const offers = ids.length ? await s<{ listing_id: string; n: number; mine: string | null }[]>`
    select listing_id, count(*) filter (where status in ('pending','accepted'))::int as n,
      max(case when account_id = ${me.account_id} then status end) as mine
    from connect_offers where listing_id = any(${ids}) group by listing_id` : [];
  const byL = new Map(offers.map((o) => [o.listing_id, o]));
  const profiles = await publicProfiles(s, [...new Set(rows.map((r) => r.account_id))]);
  const { props, out } = await freeHomes(me.account_id, rows);
  // The card's photo: your own home that's free for those dates (the one you'd offer), so you can picture the stay.
  const firstFree = new Map(rows.map((l) => [l.id, (out.get(l.id) ?? []).find((h) => h.free && sameCity(h.city, l.city))?.id ?? null]));
  const covers = await homePhotos([...new Set([...firstFree.values()].filter(Boolean) as string[])]);
  const list = rows.map((l) => {
    const homes = out.get(l.id) ?? [];
    const nearby = homes.filter((h) => h.free && sameCity(h.city, l.city));
    const fid = firstFree.get(l.id);
    return {
      ...publicListing(l, byL.get(l.id)?.n ?? 0), host: REVEALED.includes(byL.get(l.id)?.mine ?? "") ? stripProfile(profiles.get(l.account_id)) : anonProfile(profiles.get(l.account_id)), myOffer: byL.get(l.id)?.mine ?? null,
      cover: fid ? covers.get(fid)?.[0] ?? null : null,
      match: nearby.map((h) => ({ id: h.id, name: h.name })), freeElsewhere: homes.filter((h) => h.free).length - nearby.length,
    };
  });
  const shown = q.get("match") ? list.filter((l) => l.match.length) : list;
  return json({ listings: shown, homes: props.length });
});
