import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { confirmRequest, requestById, sdb } from "@/lib/booking-site";
import { channelDb } from "@/lib/channels";
import { confirmBookingPayment, emailGuest } from "@/lib/site-booking";
import { stripe } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Accept or decline a booking request from the website, or cancel a website booking. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  const r = await requestById(me.account_id, id);
  if (!r) bad("That booking doesn't exist.", 404);
  const body = await req.json().catch(() => ({}));
  const action = body.action;
  const s = await sdb();
  if (action === "accept") {
    if (r!.status !== "request" && r!.status !== "inquiry") bad("This request has already been answered.");
    await confirmRequest(me.account_id, r!);
    await emailGuest(me.account_id, (await requestById(me.account_id, r!.id))!, "confirmed").catch((e) => console.error("guest email", e));
  } else if (action === "decline") {
    if (r!.status !== "request" && r!.status !== "inquiry") bad("This request has already been answered.");
    await s`update site_requests set status = 'declined', decided_at = now() where id = ${r!.id}`;
  } else if (action === "cancel") {
    if (r!.status !== "confirmed") bad("Only confirmed bookings can be cancelled.");
    if (r!.booking_id) { const c = await channelDb(me.account_id); await c`delete from bookings where id = ${r!.booking_id}`; }
    await s`update site_requests set status = 'cancelled', decided_at = now() where id = ${r!.id}`;
    // Close any open card payment page, then record a payment that went through just before.
    if (r!.pay_session && r!.pay_account) {
      await stripe().checkout.sessions.expire(r!.pay_session, {}, { stripeAccount: r!.pay_account }).catch(() => {});
      await confirmBookingPayment(r!.id, me.account_id).catch(() => false);
    }
  } else if (action === "record-payment") {
    // A bank transfer or cash payment the host received: added to what the guest has paid, and shown on their invoice.
    const b = body;
    const amount = Math.round(Number(b.amount) * 100) / 100;
    if (!(amount > 0) || amount > 1_000_000) bad("Enter the amount received.");
    const how = typeof b.how === "string" && b.how.trim() ? b.how.trim().slice(0, 40) : "Bank transfer";
    await s`update site_requests set paid = paid + ${amount}, paid_at = now(), payments = payments || ${s.json([{ at: new Date().toISOString(), amount, how }] as never)}::jsonb where id = ${r!.id}`;
    await emailGuest(me.account_id, (await requestById(me.account_id, r!.id))!, "paid").catch((e) => console.error("guest email", e));
  } else bad("Choose accept, decline or cancel.");
  return json({ ok: true });
});
