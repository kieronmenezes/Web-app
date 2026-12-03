import { dayLabel } from "@/lib/connect-shared";
import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { encrypt, decrypt } from "@/lib/crypto";
import { cdb, requireProfile, LISTING_COLS, makeGuestLink, currentGuestUrl, textGuest, textHost, type Listing, type Offer } from "@/lib/connect";

export const dynamic = "force-dynamic";

/**
 * Host who passed the booking on:  accept { guestFirst, guestPhone?, text? }  ·  decline  ·  resend { guestPhone? }
 * Host who offered:                withdraw
 * Either, after check-out:         complete
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const p = await requireProfile(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Not found.", 404);
  const s = await cdb();
  const [o] = await s<Offer[]>`select * from connect_offers where id = ${id}`;
  if (!o) bad("Not found.", 404);
  const [l] = await s<Listing[]>`select ${LISTING_COLS(s)} from connect_listings l where l.id = ${o.listing_id}`;
  const lister = l.account_id === me.account_id, offerer = o.account_id === me.account_id;
  if (!lister && !offerer) bad("Not found.", 404);
  const b = await req.json().catch(() => ({}));
  const sendInvite = async (phone: string, url: string) =>
    textGuest(phone, `Hi ${l.guest_first || "there"}, it's ${p.display_name}. We can't host your stay on ${dayLabel(l.check_in)}, so we've found you a great alternative nearby. See it and confirm here: ${url}`);

  if (b.action === "accept" && lister) {
    if (l.status !== "open") bad(l.status === "guest_invited" ? "You've already chosen an offer. The guest is deciding." : "This booking isn't open any more.");
    if (o.status !== "pending") bad("This offer isn't available any more.");
    const first = str(b.guestFirst, 40, "Guest's first name");
    const phone = str(b.guestPhone, 30, "Guest's mobile", false);
    await s`update connect_offers set status = 'accepted', updated_at = now() where id = ${o.id}`;
    await s`update connect_listings set status = 'guest_invited', accepted_offer = ${o.id}, guest_first = ${first}, guest_phone_enc = ${phone ? encrypt(phone) : null},
      guest_invited_at = now(), updated_at = now() where id = ${l.id}`;
    const url = await makeGuestLink(s, l.id, l.account_id);
    let texted = false;
    if (phone && b.text) { l.guest_first = first; await sendInvite(phone, url); texted = true; }
    await textHost(o.account_id, `${p.display_name} chose your offer for ${l.ref} (${l.city}, ${dayLabel(l.check_in)}). We've asked the guest to confirm. Keep the dates free.`);
    return json({ link: url, texted });
  }
  if (b.action === "resend" && lister) {
    if (l.status !== "guest_invited" || l.accepted_offer !== o.id) bad("There's no invitation waiting for this offer.");
    const url = (await currentGuestUrl(l)) ?? (await makeGuestLink(s, l.id, l.account_id));
    const phone = str(b.guestPhone, 30, "Guest's mobile", false) || decrypt(l.guest_phone_enc) || "";
    if (b.text) { if (!phone) bad("Add the guest's mobile number."); await sendInvite(phone, url); }
    if (phone) await s`update connect_listings set guest_phone_enc = ${encrypt(phone)} where id = ${l.id}`;
    return json({ link: url, texted: !!b.text });
  }
  if (b.action === "decline" && lister) {
    if (!["pending", "accepted"].includes(o.status)) bad("This offer is already closed.");
    await s`update connect_offers set status = 'declined', updated_at = now() where id = ${o.id}`;
    if (l.accepted_offer === o.id) await s`update connect_listings set status = 'open', accepted_offer = null, token_hash = null, token_enc = null, updated_at = now() where id = ${l.id}`;
    return json({ ok: true });
  }
  if (b.action === "withdraw" && offerer) {
    if (!["pending", "accepted"].includes(o.status)) bad(o.status === "confirmed" ? "The guest has confirmed. Message the other host if something's wrong." : "This offer is already closed.");
    await s`update connect_offers set status = 'withdrawn', updated_at = now() where id = ${o.id}`;
    if (l.accepted_offer === o.id) {
      await s`update connect_listings set status = 'open', accepted_offer = null, token_hash = null, token_enc = null, updated_at = now() where id = ${l.id}`;
      await textHost(l.account_id, `the home you chose for ${l.ref} has been withdrawn, so the guest link no longer works. Your booking is open for offers again.`);
    }
    return json({ ok: true });
  }
  if (b.action === "complete") {
    if (o.status !== "confirmed") bad("Only a confirmed stay can be completed.");
    if (l.check_out > new Date().toISOString().slice(0, 10)) bad("You can mark it complete after check-out.");
    await s`update connect_offers set status = 'completed', updated_at = now() where id = ${o.id}`;
    await s`update connect_listings set status = 'completed', updated_at = now() where id = ${l.id}`;
    return json({ ok: true });
  }
  bad("That can't be done.");
});
