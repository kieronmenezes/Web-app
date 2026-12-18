import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { cdb, requireProfile, freeHomes, homePhotos, clean, textHost, LISTING_COLS, type Listing } from "@/lib/connect";
import { AMENITIES, TYPES, redact, dayLabel } from "@/lib/connect-shared";

export const dynamic = "force-dynamic";

/** Offer one of your homes for a booking another host is passing on. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const p = await requireProfile(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Not found.", 404);
  const s = await cdb();
  const [l] = await s<Listing[]>`select ${LISTING_COLS(s)} from connect_listings l where l.id = ${id}`;
  if (!l || l.status !== "open") bad("This booking isn't taking offers any more.", 409);
  if (l.account_id === me.account_id) bad("You can't offer on your own booking.");
  const b = await req.json().catch(() => ({}));
  const propertyId = str(b.propertyId, 40, "Home");
  const m = await db();
  const [prop] = await m<{ id: string }[]>`select id from properties where id = ${propertyId} and account_id = ${me.account_id} and active`;
  if (!prop) bad("Choose one of your homes.");
  // Guests only go to real listings on TrustiHost: the home must have its listing photos here.
  if (!(await homePhotos([propertyId])).get(propertyId)?.length) bad("Only homes listed on your TrustiHost, with their listing photos, can take a guest. Add this home's photos under Properties first.");
  const { out } = await freeHomes(me.account_id, [l]);
  if (!out.get(l.id)?.find((h) => h.id === propertyId)?.free) bad("That home has a booking on these dates. Choose another, or free up the dates first.");
  const price = Math.round(Number(b.price) * 100);
  if (!Number.isFinite(price) || price < 100 || price > 10_000_000) bad("Enter the total price for the stay.");
  const headline = str(b.headline, 90, "Headline");
  const desc = redact(str(b.description, 1500, "Description", false));
  const sleeps = Number(b.sleeps), bedrooms = Number(b.bedrooms);
  if (!Number.isInteger(sleeps) || sleeps < 1 || sleeps > 40) bad("How many does it sleep?");
  if (sleeps < l.adults + l.children) bad(`This home needs to sleep at least ${l.adults + l.children}.`);
  const [o] = await s<{ id: string }[]>`insert into connect_offers (listing_id, account_id, property_id, headline, location, description, prop_type, bedrooms, bathrooms, sleeps, amenities, price_pence)
    values (${l.id}, ${me.account_id}, ${propertyId}, ${clean(headline)}, ${clean(str(b.location, 80, "Where it is", false))}, ${desc.text},
      ${(TYPES as readonly string[]).includes(b.type) ? b.type : ""}, ${Number.isInteger(bedrooms) ? Math.max(0, Math.min(20, bedrooms)) : 1}, ${Number.isFinite(Number(b.bathrooms)) ? Math.max(0, Math.min(20, Math.round(Number(b.bathrooms) * 2) / 2)) : null}, ${sleeps},
      ${(Array.isArray(b.amenities) ? b.amenities : []).map(String).filter((a: string) => (AMENITIES as readonly string[]).includes(a))}, ${price})
    on conflict do nothing returning id`;
  if (!o) bad("You've already made an offer on this booking.", 409);
  await textHost(l.account_id, `${p.display_name} offered a home for ${l.ref} (${l.city}, ${dayLabel(l.check_in)}): £${(price / 100).toFixed(0)}. Compare offers in Host Connect.`);
  return json({ id: o.id, hidden: desc.hidden }, 201);
});
