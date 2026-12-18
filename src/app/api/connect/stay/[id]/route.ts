import { dayLabel } from "@/lib/connect-shared";
import { handle, json, str, bad } from "@/lib/http";
import { encrypt } from "@/lib/crypto";
import { award, guestAccess, publicProfiles, stripProfile, addToCalendar, textHost, type Offer } from "@/lib/connect";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** The guest's view of the home they've been offered. */
export const GET = handle(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { s, l } = await guestAccess(id, req.headers.get("x-guest-token"));
  const [o] = l.accepted_offer ? await s<Offer[]>`select * from connect_offers where id = ${l.accepted_offer}` : [];
  if (!o) bad("This offer is no longer available. Contact the host you booked with.", 410);
  const profiles = await publicProfiles(s, [l.account_id, o.account_id]);
  const from = stripProfile(profiles.get(l.account_id)), to = stripProfile(profiles.get(o.account_id));
  return json({
    status: l.status === "guest_invited" ? "waiting" : l.status === "confirmed" || l.status === "completed" ? "confirmed" : "closed",
    stay: { first: l.guest_first, check_in: l.check_in, check_out: l.check_out, adults: l.adults, children: l.children, city: l.city },
    from: from?.name ?? "Your host",
    home: { headline: o.headline, location: o.location, description: o.description, type: o.prop_type, bedrooms: o.bedrooms, sleeps: o.sleeps, amenities: o.amenities, price_pence: o.price_pence },
    host: to,
  });
});

/** The guest confirms (sharing their details with the new host) or says no. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { s, l } = await guestAccess(id, req.headers.get("x-guest-token"));
  if (l.status !== "guest_invited" || !l.accepted_offer) bad(l.status === "confirmed" ? "You've already confirmed this stay." : "This offer is no longer available.", 409);
  const [o] = await s<Offer[]>`select * from connect_offers where id = ${l.accepted_offer}`;
  if (!o || o.status !== "accepted") bad("This offer is no longer available.", 410);
  const b = await req.json().catch(() => ({}));
  const profiles = await publicProfiles(s, [l.account_id, o.account_id]);
  const fromName = profiles.get(l.account_id)?.display_name ?? "The host", toName = profiles.get(o.account_id)?.display_name ?? "the new host";

  if (b.action === "decline") {
    const why = str(b.reason, 300, "Reason", false);
    await s`update connect_offers set status = 'guest_declined', updated_at = now() where id = ${o.id}`;
    await s`update connect_listings set status = 'open', accepted_offer = null, token_hash = null, token_enc = null, guest_answered_at = now(), updated_at = now() where id = ${l.id}`;
    await textHost(l.account_id, `the guest for ${l.ref} said no to ${toName}'s home${why ? `: "${why}"` : ""}. Your booking is open for offers again.`);
    await textHost(o.account_id, `the guest for ${l.ref} decided not to take your home. The dates are free again.`);
    return json({ ok: true, status: "declined" });
  }
  if (b.action !== "accept") bad("Unknown action.");
  if (b.agree !== true) bad(`Tick the box to share your details with ${toName}.`);
  const name = str(b.name, 120, "Your full name");
  const email = str(b.email, 200, "Email");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad("Check your email address.");
  const phone = str(b.phone, 30, "Mobile");
  // Last check that the home is still free (it might have been booked elsewhere since the offer).
  const t = await (await import("@/lib/channels")).channelDb(o.account_id);
  const clash = await t`select 1 from bookings where property_id = ${o.property_id} and check_in < ${l.check_out} and check_out > ${l.check_in} and not (source = 'manual' and external_id = ${"connect:" + l.ref}) limit 1`;
  if (clash.length) {
    await s`update connect_offers set status = 'withdrawn', updated_at = now() where id = ${o.id}`;
    await s`update connect_listings set status = 'open', accepted_offer = null, token_hash = null, token_enc = null, updated_at = now() where id = ${l.id}`;
    await textHost(l.account_id, `the home chosen for ${l.ref} was booked elsewhere before the guest confirmed. Your booking is open for offers again.`);
    bad(`Sorry, this home has just been booked. ${fromName} will find you another option.`, 409);
  }
  const fee = Math.round((o.price_pence * l.fee_pct) / 100);
  // With a referral fee, the receiving host gets the guest's name once the fee is paid.
  const bookingId = await addToCalendar(o, l, fee ? `Host Connect guest (${l.ref})` : name);
  await s`update connect_offers set status = 'confirmed', fee_pence = ${fee}, booking_id = ${bookingId}, updated_at = now() where id = ${o.id}`;
  await s`update connect_offers set status = 'declined', updated_at = now() where listing_id = ${l.id} and id <> ${o.id} and status = 'pending'`;
  await s`update connect_listings set status = 'confirmed', guest_name_enc = ${encrypt(name)}, guest_email_enc = ${encrypt(email)}, guest_contact_phone_enc = ${encrypt(phone)},
    guest_answered_at = now(), updated_at = now() where id = ${l.id}`;
  await award(s, l.account_id, "passed", l.id);
  await award(s, o.account_id, "took", o.id);
  const m = await db();
  const [prop] = await m<{ name: string }[]>`select name from properties where id = ${o.property_id}`;
  await textHost(o.account_id, fee
    ? `confirmed! A guest is staying at ${prop?.name ?? "your home"} ${dayLabel(l.check_in)} to ${dayLabel(l.check_out)} (${l.ref}). It's in your calendar. Pay the referral fee in Host Connect to see their name and contact details.`
    : `confirmed! ${name} is staying at ${prop?.name ?? "your home"} ${dayLabel(l.check_in)} to ${dayLabel(l.check_out)} (${l.ref}). It's in your calendar. Send them check-in details and payment from Host Connect.`);
  await textHost(l.account_id, `your guest for ${l.ref} confirmed ${toName}'s home. Cancel the original booking on the booking site.`);
  return json({ ok: true, status: "confirmed" });
});
