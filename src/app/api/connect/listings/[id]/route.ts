import { dayLabel } from "@/lib/connect-shared";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { clawBack, cdb, requireProfile, publicProfiles, stripProfile, publicListing, freeHomes, sameCity, LISTING_COLS, removeFromCalendar, textHost, type Listing, type Offer, anonProfile, REVEALED } from "@/lib/connect";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Not found.", 404);
  const s = await cdb();
  const [l] = await s<Listing[]>`select ${LISTING_COLS(s)} from connect_listings l where l.id = ${id}`;
  if (!l) bad("Not found.", 404);
  return { s, l };
}

/** Another host's advert: the public details, your offer if you made one, and which of your homes are free. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  const { s, l } = await load((await ctx.params).id);
  const [mine] = await s<Offer[]>`select * from connect_offers where listing_id = ${l.id} and account_id = ${me.account_id} order by created_at desc limit 1`;
  if (l.account_id !== me.account_id && l.status !== "open" && !mine) bad("This booking has been taken.", 404);
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from connect_offers where listing_id = ${l.id} and status in ('pending','accepted')`;
  const prof = (await publicProfiles(s, [l.account_id])).get(l.account_id);
  const host = l.account_id === me.account_id || REVEALED.includes(mine?.status ?? "") ? stripProfile(prof) : anonProfile(prof);
  const { out } = await freeHomes(me.account_id, [l]);
  const homes = (out.get(l.id) ?? []).map((h) => ({ ...h, near: sameCity(h.city, l.city) })).sort((a, b) => Number(b.free) - Number(a.free) || Number(b.near) - Number(a.near));
  return json({ listing: publicListing(l, n), host, myOffer: mine ?? null, homes, own: l.account_id === me.account_id });
});

/** Cancel your advert. */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  const { s, l } = await load((await ctx.params).id);
  if (l.account_id !== me.account_id) bad("Not found.", 404);
  const b = await req.json().catch(() => ({}));
  if (b.cancel !== true) bad("Nothing to change.");
  if (["completed", "cancelled"].includes(l.status)) bad("This is already closed.");
  const offers = await s<Offer[]>`select * from connect_offers where listing_id = ${l.id} and status in ('pending','accepted','confirmed')`;
  for (const o of offers) {
    if (o.status === "confirmed") { await removeFromCalendar(o, l).catch(() => {}); await clawBack(s, l.id, o.id); }
    await textHost(o.account_id, `the booking ${l.ref} in ${l.city} (${dayLabel(l.check_in)}) was cancelled by the host passing it on.${o.status === "confirmed" ? " It's been taken out of your calendar." : ""}`);
  }
  await s`update connect_offers set status = 'declined', updated_at = now() where listing_id = ${l.id} and status in ('pending','accepted','confirmed')`;
  await s`update connect_listings set status = 'cancelled', token_hash = null, token_enc = null, updated_at = now() where id = ${l.id}`;
  return json({ ok: true });
});
