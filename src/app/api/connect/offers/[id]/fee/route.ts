import { requireStaff } from "@/lib/auth";
import { bad, handle, json } from "@/lib/http";
import { billingConfigured, stripe } from "@/lib/billing";
import { mainOrigin } from "@/lib/domains";
import { cdb, requireProfile, payoutAccount, connectCut, textHost, LISTING_COLS, type Listing, type Offer } from "@/lib/connect";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/**
 * The receiving host pays the referral fee by card. It goes straight to the passing host's Stripe account
 * (TrustiHost never holds it), and the guest's name and contact details unlock once it's paid.
 */
export const POST = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  if (!billingConfigured()) bad("Card payments aren't available yet.", 503);
  const s = await cdb();
  const [o] = await s<(Offer & { fee_paid_at: Date | null })[]>`select * from connect_offers where id = ${(await ctx.params).id} and account_id = ${me.account_id}`;
  if (!o) bad("Offer not found.", 404);
  if (!["confirmed", "completed"].includes(o.status)) bad("The guest hasn't confirmed this stay yet.");
  if (!o.fee_pence || o.fee_paid_at) return json({ paid: true });
  const [l] = await s<Listing[]>`select ${LISTING_COLS(s)} from connect_listings l where l.id = ${o.listing_id}`;
  const acct = await payoutAccount(l.account_id);
  if (!acct) {
    await textHost(l.account_id, `a host is ready to pay your ${l.ref} referral fee. Set up payouts in TrustiHost (Booking website, then Payments) so it can reach you.`);
    bad("The host who passed this booking hasn't set up payouts yet. We've reminded them, try again shortly.", 409);
  }
  const origin = mainOrigin();
  const cut = await connectCut(l.account_id, o.fee_pence);
  const ses = await stripe().checkout.sessions.create({
    mode: "payment",
    // TrustiHost's small share comes out of what the passing host receives.
    ...(cut > 0 && cut < o.fee_pence ? { payment_intent_data: { application_fee_amount: cut } } : {}),
    line_items: [{ quantity: 1, price_data: { currency: "gbp", unit_amount: o.fee_pence, product_data: { name: `Host Connect referral fee · ${l.ref}` } } }],
    success_url: `${origin}/connect?tab=offers&fee=${o.id}`,
    cancel_url: `${origin}/connect?tab=offers`,
    metadata: { trustihost_connect_offer: o.id, ref: l.ref },
  }, { stripeAccount: acct });
  await s`update connect_offers set fee_session = ${ses.id + "|" + acct}, updated_at = now() where id = ${o.id}`;
  return json({ url: ses.url });
});
