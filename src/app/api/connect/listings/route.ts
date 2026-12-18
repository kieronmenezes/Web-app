import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { billingConfigured } from "@/lib/billing";
import { payoutAccount } from "@/lib/connect";
import { award, cdb, requireProfile, publicProfiles, stripProfile, anonProfile, REVEALED, homePhotos, newRef, currentGuestUrl, guestDetails, LISTING_COLS, clean, textHost, sameCity, type Listing, type Offer } from "@/lib/connect";
import { AMENITIES, NEEDS, REASONS, TYPES, FEES, dayLabel, LISTING_POINTS_PER_WEEK } from "@/lib/connect-shared";

export const dynamic = "force-dynamic";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, min: number, max: number, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) bad(`${name} should be between ${min} and ${max}.`);
  return n;
};

/** The bookings you're passing on, with the offers other hosts have made. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  const s = await cdb();
  const rows = await s<Listing[]>`select ${LISTING_COLS(s)} from connect_listings l where l.account_id = ${me.account_id} order by (l.status in ('open','guest_invited')) desc, l.check_in limit 200`;
  const ids = rows.map((r) => r.id);
  const offers = ids.length ? await s<Offer[]>`select * from connect_offers where listing_id = any(${ids}) and status <> 'withdrawn' order by price_pence` : [];
  const msgs = offers.length ? await s<{ offer_id: string; n: number; last: Date }[]>`select offer_id, count(*)::int as n, max(created_at) as last from connect_messages where offer_id = any(${offers.map((o) => o.id)}) group by offer_id` : [];
  const profiles = await publicProfiles(s, [...new Set(offers.map((o) => o.account_id))]);
  const reviewed = offers.length ? await s<{ offer_id: string }[]>`select offer_id from connect_reviews where from_account = ${me.account_id} and offer_id = any(${offers.map((o) => o.id)})` : [];
  const pics = await homePhotos([...new Set(offers.map((o) => o.property_id))]);
  const listings = await Promise.all(rows.map(async (l) => {
    const mine = offers.filter((o) => o.listing_id === l.id).map(({ property_id, booking_id: _b, account_id, ...o }) => ({
      ...o, photos: pics.get(property_id) ?? [], host: REVEALED.includes(o.status) ? stripProfile(profiles.get(account_id)) : anonProfile(profiles.get(account_id)), messages: msgs.find((m) => m.offer_id === o.id)?.n ?? 0, reviewed: reviewed.some((r) => r.offer_id === o.id),
    }));
    const { token_hash: _h, token_enc: _e, guest_phone_enc: _g, guest_name_enc: _n, guest_email_enc: _m, guest_contact_phone_enc: _c, ...safe } = l;
    return {
      ...safe, offers: mine,
      guestLink: l.status === "guest_invited" ? await currentGuestUrl(l) : null,
      guest: ["confirmed", "completed"].includes(l.status) ? { name: guestDetails(l).name } : null,
    };
  }));
  return json({ listings });
});

/** Pass a booking on: an anonymous advert other hosts can offer a home for. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const p = await requireProfile(me.account_id);
  const b = await req.json().catch(() => ({}));
  const checkIn = str(b.checkIn, 10, "Check-in"), checkOut = str(b.checkOut, 10, "Check-out");
  if (!DATE.test(checkIn) || !DATE.test(checkOut)) bad("Choose the check-in and check-out dates.");
  if (checkOut <= checkIn) bad("Check-out must be after check-in.");
  if (checkIn < new Date().toISOString().slice(0, 10)) bad("Check-in is in the past.");
  const city = clean(str(b.city, 60, "Town or city"));
  const adults = int(b.adults ?? 1, 1, 30, "Adults"), children = int(b.children ?? 0, 0, 20, "Children"), bedrooms = int(b.bedrooms ?? 1, 0, 20, "Bedrooms");
  const budget = b.budget === "" || b.budget == null ? null : Math.round(Number(b.budget) * 100);
  if (budget !== null && (!Number.isFinite(budget) || budget < 0 || budget > 10_000_000)) bad("The budget doesn't look right.");
  const fee = FEES.includes(Number(b.fee) as never) ? Number(b.fee) : 10;
  // Referral fees are paid by card inside TrustiHost, straight to your Stripe account, so payouts must be set up first.
  if (fee > 0 && billingConfigured() && !(await payoutAccount(me.account_id)))
    bad("To earn a referral fee, connect Stripe first: Settings, then Integrations, then Stripe payments (it takes a few minutes). Or choose 0% to pass this one on for free.");
  // A short summary of the home the guest booked, so offers can match it like for like (no photos: they could identify the listing).
  const origBeds = b.origBeds === "" || b.origBeds == null ? null : int(b.origBeds, 1, 40, "Beds");
  const origBaths = b.origBaths === "" || b.origBaths == null ? null : Math.round(Number(b.origBaths) * 2) / 2;
  if (origBaths !== null && (!Number.isFinite(origBaths) || origBaths < 0 || origBaths > 20)) bad("Bathrooms doesn't look right.");
  const origNightly = b.origNightly === "" || b.origNightly == null ? null : Math.round(Number(b.origNightly) * 100);
  if (origNightly !== null && (!Number.isFinite(origNightly) || origNightly < 0 || origNightly > 1_000_000)) bad("The nightly price doesn't look right.");
  const origFeatures = (Array.isArray(b.origFeatures) ? b.origFeatures : []).map(String).filter((a: string) => (AMENITIES as readonly string[]).includes(a));
  const needs = (Array.isArray(b.needs) ? b.needs : []).map(String).filter((n: string) => (NEEDS as readonly string[]).includes(n));
  const s = await cdb();
  const ref = await newRef(s);
  const [l] = await s<{ id: string }[]>`insert into connect_listings (ref, account_id, city, area, check_in, check_out, adults, children, bedrooms, prop_type, needs, budget_pence, fee_pct, reason, notes, orig_beds, orig_baths, orig_features, orig_nightly_pence)
    values (${ref}, ${me.account_id}, ${city}, ${clean(str(b.area, 80, "Area", false))}, ${checkIn}, ${checkOut}, ${adults}, ${children}, ${bedrooms},
      ${(TYPES as readonly string[]).includes(b.type) ? b.type : ""}, ${needs}, ${budget}, ${fee}, ${REASONS.some((r) => r.key === b.reason) ? b.reason : "other"},
      ${clean(str(b.notes, 1000, "Notes", false))}, ${origBeds}, ${origBaths}, ${origFeatures}, ${origNightly}) returning id`;
  // Let hosts who cover that town know there's a booking going.
  const near = await s<{ account_id: string; cities: string[] }[]>`select account_id, cities from connect_profiles where not suspended and account_id <> ${me.account_id}`;
  for (const h of near.filter((h) => h.cities.some((c) => sameCity(c, city))).slice(0, 25)) {
    await textHost(h.account_id, `${p.display_name} is passing on a booking in ${city}: ${dayLabel(checkIn)} to ${dayLabel(checkOut)}, ${adults + children} guest${adults + children > 1 ? "s" : ""}. Make an offer if you have space.`);
  }
  // Points for listing, capped each week so nobody can farm them with throwaway adverts.
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from connect_points where account_id = ${me.account_id} and reason = 'listed' and created_at > now() - interval '7 days'`;
  if (n < LISTING_POINTS_PER_WEEK) await award(s, me.account_id, "listed", l.id);
  return json({ id: l.id, ref }, 201);
});
