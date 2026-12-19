import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { db } from "@/lib/db";
import { cdb, requireProfile, publicProfiles, stripProfile, publicListing, guestDetails, LISTING_COLS, type Listing, type Offer, anonProfile, REVEALED, feeSettled, settleFee } from "@/lib/connect";

export const dynamic = "force-dynamic";

/** Offers you've made on other hosts' bookings. Once a guest confirms, you get their details. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  const s = await cdb();
  let offers = await s<(Offer & { fee_session: string | null; fee_paid_at: Date | null; guest_paid_at: Date | null })[]>`select * from connect_offers where account_id = ${me.account_id} order by created_at desc limit 200`;
  const ids = [...new Set(offers.map((o) => o.listing_id))];
  const listings = ids.length ? await s<Listing[]>`select ${LISTING_COLS(s)} from connect_listings l where l.id = any(${ids})` : [];
  // Just back from paying a referral fee: check with Stripe and unlock the guest's details.
  let changed = false;
  for (const o of offers) if (o.fee_session && (o.fee_session.startsWith("g:") ? !o.guest_paid_at : !o.fee_paid_at && o.fee_pence)) { const l = listings.find((x) => x.id === o.listing_id); if (l && await settleFee(o, l)) changed = true; }
  if (changed) offers = await s<(Offer & { fee_session: string | null; fee_paid_at: Date | null; guest_paid_at: Date | null })[]>`select * from connect_offers where account_id = ${me.account_id} order by created_at desc limit 200`;
  const profiles = await publicProfiles(s, [...new Set(listings.map((l) => l.account_id))]);
  const m = await db();
  const props = await m<{ id: string; name: string }[]>`select id, name from properties where account_id = ${me.account_id}`;
  const reviewed = offers.length ? await s<{ offer_id: string }[]>`select offer_id from connect_reviews where from_account = ${me.account_id} and offer_id = any(${offers.map((o) => o.id)})` : [];
  const msgs = offers.length ? await s<{ offer_id: string; n: number }[]>`select offer_id, count(*)::int as n from connect_messages where offer_id = any(${offers.map((o) => o.id)}) group by offer_id` : [];
  return json({
    offers: offers.map((o) => {
      const l = listings.find((x) => x.id === o.listing_id)!;
      const won = ["confirmed", "completed"].includes(o.status) && l.accepted_offer === o.id;
      const paid = won && feeSettled(o as Offer & { fee_paid_at?: Date | null });
      return {
        ...o, home: props.find((p) => p.id === o.property_id)?.name ?? "A home", listing: publicListing(l), host: REVEALED.includes(o.status) ? stripProfile(profiles.get(l.account_id)) : anonProfile(profiles.get(l.account_id)),
        guest: paid ? guestDetails(l) : null, feeDue: won && !paid && !o.fee_session?.startsWith("g:") ? o.fee_pence : null, guestPaying: won && !paid && !!o.fee_session?.startsWith("g:"), won, reviewed: reviewed.some((r) => r.offer_id === o.id), messages: msgs.find((x) => x.offer_id === o.id)?.n ?? 0,
      };
    }),
  });
});
