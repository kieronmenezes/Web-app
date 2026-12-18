import type Stripe from "stripe";
import { bad } from "./http";
import { HttpError } from "./errors";
import { billingConfigured, stripe } from "./billing";
import { money, paymentInfo, requestById, sdb, siteListing, type SiteRequest, type SiteSettings } from "./booking-site";
import { fillAgreement } from "./rental-agreement";
import { emailReady, sendEmail } from "./email";
import { hostsOf, send } from "./notifications";
import { mainOrigin } from "./domains";

/**
 * Direct bookings: the rental agreement, card payments on the host's own Stripe account, and the guest's invoice.
 *
 * Each host connects their own Stripe account. A guest's card payment is a "direct charge" on that account,
 * so the money goes straight to the host's bank and TrustiHost never holds it. Stripe's fee comes out of the payment.
 */

const MIN: Record<string, number> = { GBP: 0.3, EUR: 0.5, USD: 0.5 };
const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const round2 = (x: number) => Math.round(x * 100) / 100;

/* ---------- rental agreement ---------- */

/**
 * The agreement for one booking, filled in. `r` needs the stay, the guest's name, contact and address.
 * The property is named by its area only: the preview is public, so the exact street address isn't shown before booking.
 */
export async function agreementFor(accountId: string, settings: SiteSettings, slug: string, r: {
  ref?: string; name: string; email?: string; phone?: string; address?: string; check_in: string; check_out: string; guests: number; total?: number | null; currency?: string | null;
}, fullAddress = false) {
  const l = await siteListing(accountId, slug);
  if (!l) bad("This home isn't available to book.", 404);
  const s = await sdb();
  const [p] = await s<{ address: string; city: string }[]>`select address, city from properties where id = ${l!.listing.id}`;
  const rule = (k: string) => l!.rules.find(([n]) => n === k)?.[1] ?? "";
  const nights = Math.round((Date.parse(r.check_out) - Date.parse(r.check_in)) / 86400000);
  const deposit = await depositText(l!.listing.id, r.currency ?? l!.listing.currency);
  const rules = [l!.houseRules, ...l!.rules.filter(([k]) => !["Check-in", "Check-out"].includes(k)).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join("\n");
  return fillAgreement(settings.agreement, {
    host: settings.name, guest_name: r.name, guest_address: r.address ?? "", guest_email: r.email ?? "", guest_phone: r.phone ?? "",
    property: l!.listing.name, property_address: (fullAddress ? [p?.address, p?.city].filter(Boolean).join(", ") : [l!.area, p?.city].filter((x, i, a) => x && a.indexOf(x) === i).join(", ")) || l!.area,
    check_in: nice(r.check_in), check_out: nice(r.check_out), check_in_time: rule("Check-in").replace(/^from /, ""), check_out_time: rule("Check-out").replace(/^by /, ""),
    nights: String(nights), guests: String(r.guests), total: r.total != null ? money(r.total, r.currency ?? "GBP") : "as shown on the booking page",
    deposit, cancellation: l!.policy ? `${l!.policy.name}. ${l!.policy.text}` : "As agreed with the Host.", house_rules: rules || "As given by the Host.",
    date: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }), ref: r.ref ?? "given once booked",
  });
}

async function depositText(propertyId: string, cur: string) {
  const { rawProfile } = await import("./property-profile-server");
  const d = await rawProfile(propertyId);
  const amt = typeof d.deposit?.amount === "number" ? d.deposit.amount : 0;
  if (!amt || d.deposit?.method === "Not taken") return "No damage deposit is taken for this stay.";
  return `A refundable damage deposit of ${money(amt, cur)} is included in the price. It is returned within 14 days after check-out, less the cost of any damage or extra cleaning.`;
}

/* ---------- host: connecting Stripe ---------- */

export type HostStripe = { available: boolean; connected: boolean; ready: boolean };

/** Where the host is with card payments. Asks Stripe for the latest, since setup happens on Stripe's pages. */
export async function hostStripe(accountId: string): Promise<HostStripe> {
  if (!billingConfigured()) return { available: false, connected: false, ready: false };
  const s = await sdb();
  const [r] = await s<{ stripe_account: string | null; stripe_ready: boolean }[]>`select stripe_account, stripe_ready from booking_sites where account_id = ${accountId}`;
  if (!r?.stripe_account) return { available: true, connected: false, ready: false };
  let acct: Stripe.Account;
  try { acct = await stripe().accounts.retrieve(r.stripe_account); } catch (e) { console.error("stripe account check", (e as Error).message); return { available: true, connected: true, ready: r.stripe_ready }; }
  const ready = !!acct.charges_enabled;
  if (ready !== r.stripe_ready) await s`update booking_sites set stripe_ready = ${ready} where account_id = ${accountId}`;
  return { available: true, connected: true, ready };
}

/** Makes the host's Stripe account (once) and returns Stripe's page where they add their business and bank details. */
export async function startHostStripe(accountId: string, who: { email: string; business: string }, origin: string, back = "/staff/website?tab=payments"): Promise<string> {
  if (!billingConfigured()) bad("Card payments aren't available yet.", 503);
  const s = await sdb();
  const [r] = await s<{ stripe_account: string | null }[]>`select stripe_account from booking_sites where account_id = ${accountId}`;
  let account = r?.stripe_account ?? null;
  try {
    if (!account) {
      const acct = await stripe().accounts.create({
        // The host's own Stripe account: they pay Stripe's fees and Stripe handles any losses.
        controller: { stripe_dashboard: { type: "full" }, fees: { payer: "account" }, losses: { payments: "stripe" }, requirement_collection: "stripe" },
        email: who.email || undefined,
        business_profile: { name: who.business || undefined, product_description: "Holiday let bookings" },
        metadata: { trustihost_account: accountId },
      });
      account = acct.id;
      await s`update booking_sites set stripe_account = ${account}, stripe_ready = false where account_id = ${accountId}`;
    }
    const link = await stripe().accountLinks.create({
      account, type: "account_onboarding",
      refresh_url: `${origin}${back}${back.includes("?") ? "&" : "?"}stripe=retry`,
      return_url: `${origin}${back}${back.includes("?") ? "&" : "?"}stripe=back`,
    });
    return link.url;
  } catch (e) { stripeTrouble(e); }
}

function stripeTrouble(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const m = (e as { message?: string })?.message ?? String(e);
  console.error("stripe (direct bookings)", m);
  // Show Stripe's own words too, so whoever runs TrustiHost's Stripe knows what to fix (it never contains keys).
  const said = m.replace(/(sk|rk|pk)_(live|test)_[A-Za-z0-9]+/g, "[key]").slice(0, 300);
  if (/connect/i.test(m) && /sign(ed)? up|platform|enable|responsib|profile/i.test(m)) throw new HttpError(503, `Card payments aren't switched on for TrustiHost yet. Stripe says: ${said}`);
  throw new HttpError(502, "Stripe couldn't be reached just now. Please try again in a moment.");
}

/* ---------- guest: paying ---------- */

/** What the guest still owes, and what they can pay now (a deposit, or everything). */
export async function amounts(r: SiteRequest) {
  const total = Number(r.total ?? 0), paid = Number(r.paid ?? 0), cur = r.currency ?? "GBP";
  const left = round2(Math.max(0, total - paid));
  const info = await paymentInfo(r.property_id, total, r.check_in);
  const depositNow = paid === 0 && info.deposit !== null && info.deposit < total ? info.deposit : null;
  return { total, paid, left, cur, depositNow, balanceDue: info.balanceDue, info };
}

/** Can the guest pay this booking by card right now? */
export async function cardOpen(accountId: string, settings: SiteSettings, r: SiteRequest) {
  if (settings.card !== "on" || r.status !== "confirmed" || !billingConfigured()) return false;
  const { left, cur } = await amounts(r);
  if (left < (MIN[cur] ?? 0.5)) return false;
  const s = await sdb();
  const [b] = await s<{ stripe_ready: boolean }[]>`select stripe_ready from booking_sites where account_id = ${accountId}`;
  return !!b?.stripe_ready;
}

/** Opens a Stripe payment page on the host's account for the deposit or what's left. */
export async function payBooking(r0: SiteRequest & { account_id: string }, settings: SiteSettings, handle: string, deposit: boolean, origin: string) {
  let r = r0;
  const s = await sdb();
  const st = stripe();
  try {
    // An earlier payment page that went through (e.g. the deposit): record it, then carry on with what's left.
    let old: Stripe.Checkout.Session | null = null;
    if (r.pay_session && r.pay_account) {
      old = await st.checkout.sessions.retrieve(r.pay_session, {}, { stripeAccount: r.pay_account }).catch(() => null);
      if (old?.status === "complete") {
        await confirmBookingPayment(r.id, r.account_id);
        r = { ...((await requestById(r.account_id, r.id)) ?? r), account_id: r.account_id };
        if (!r.payments.some((x) => x.ref === old!.id)) bad("Your last payment is still being processed. Refresh the page in a moment.", 409);
        old = null;
      }
    }
    if (!(await cardOpen(r.account_id, settings, r))) bad("Card payment isn't available for this booking. Please pay as shown on this page.", 409);
    const [b] = await s<{ stripe_account: string }[]>`select stripe_account from booking_sites where account_id = ${r.account_id}`;
    const a = await amounts(r);
    const amount = deposit && a.depositNow ? a.depositNow : a.left;
    const [p] = await s<{ name: string }[]>`select name from properties where id = ${r.property_id}`;
    const opts = { stripeAccount: b.stripe_account };
    if (old?.status === "open" && old.amount_total === Math.round(amount * 100) && old.url) return old.url;
    if (old?.status === "open") {
      // Close the old page first, so the guest can't pay twice. If it can't be closed, don't replace it.
      try { await st.checkout.sessions.expire(r.pay_session!, {}, { stripeAccount: r.pay_account! }); }
      catch { bad("We couldn't reset your earlier payment page. Please try again in a moment.", 503); }
    }
    const what = `${p?.name ?? "Your stay"}, ${r.check_in} to ${r.check_out}`;
    const session = await st.checkout.sessions.create({
      mode: "payment",
      line_items: [{ quantity: 1, price_data: { currency: a.cur.toLowerCase(), unit_amount: Math.round(amount * 100),
        product_data: { name: `${amount < a.left ? "Deposit" : a.paid > 0 ? "Balance" : "Payment"} for booking ${r.ref}`, description: what } } }],
      customer_email: r.email,
      client_reference_id: r.id,
      metadata: { site_request: r.id, account: r.account_id, trustihost: "direct_booking" },
      payment_intent_data: { description: `Booking ${r.ref}: ${what}`, metadata: { site_request: r.id } },
      // Stripe emails the guest an invoice and receipt from the host's account.
      invoice_creation: { enabled: true, invoice_data: { description: `Booking ${r.ref}: ${what}`, footer: `${settings.name}. Thank you for booking direct.`, metadata: { site_request: r.id } } },
      success_url: `${origin}/stay/${handle}/booking/${r.token}?paid={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/stay/${handle}/booking/${r.token}`,
    }, opts);
    await s`update site_requests set pay_session = ${session.id}, pay_account = ${b.stripe_account} where id = ${r.id}`;
    if (!session.url) bad("Stripe didn't return a payment page. Please try again.", 502);
    return session.url;
  } catch (e) { stripeTrouble(e); }
}

/**
 * Asks Stripe whether the booking's open payment went through, and records it. Safe to call any number of times.
 * Returns true when a new payment was recorded.
 */
export async function confirmBookingPayment(requestId: string, accountId: string, sessionId?: string, stripeAccount?: string): Promise<boolean> {
  const r = await requestById(accountId, requestId);
  if (!r) return false;
  // A specific session (from Stripe's webhook or the return link) or else the booking's latest payment page.
  const sid = sessionId && /^cs_[\w]+$/.test(sessionId) ? sessionId : r.pay_session;
  const acct = stripeAccount && /^acct_[\w]+$/.test(stripeAccount) ? stripeAccount : r.pay_account;
  if (!sid || !acct) return false;
  if (r.payments.some((p) => p.ref === sid)) return false;
  let session: Stripe.Checkout.Session;
  try { session = await stripe().checkout.sessions.retrieve(sid, {}, { stripeAccount: acct }); }
  catch (e) { console.error("stripe session check", (e as Error).message); return false; }
  if (session.payment_status !== "paid" || session.metadata?.site_request !== r.id || !session.amount_total) return false;
  const amount = session.amount_total / 100;
  const s = await sdb();
  const entry = { at: new Date().toISOString(), amount, how: "Card (Stripe)", ref: session.id };
  const [done] = await s<{ id: string }[]>`update site_requests set paid = paid + ${amount}, paid_at = now(), payments = payments || ${s.json([entry] as never)}::jsonb
    where id = ${r.id} and not (payments @> ${s.json([{ ref: session.id }] as never)}::jsonb) returning id`;
  if (!done) return false;
  const fresh = (await requestById(accountId, r.id))!;
  const left = Math.max(0, Number(fresh.total ?? 0) - Number(fresh.paid));
  const cur = fresh.currency ?? "GBP";
  if (fresh.status !== "confirmed") {
    // Paid on a page opened before the booking was cancelled or declined: the money was taken, so record it and tell the host.
    await send(accountId, await hostsOf(accountId), {
      kind: "site_booking", url: "/staff/website?tab=bookings", dedupe: `sitepay:${session.id}`,
      title: `Refund needed: ${money(amount, cur)}`, body: `${r.name} paid ${money(amount, cur)} by card for booking ${r.ref}, which is ${fresh.status}. Refund it in your Stripe dashboard.`,
    }).catch(() => undefined);
    return true;
  }
  await send(accountId, await hostsOf(accountId), {
    kind: "site_booking", url: "/staff/website?tab=bookings", dedupe: `sitepay:${session.id}`,
    title: `Payment received: ${money(amount, cur)}`, body: `${r.name} paid ${money(amount, cur)} by card for booking ${r.ref}.${left > 0 ? ` ${money(left, cur)} still to pay.` : " Paid in full."}`,
  }).catch(() => undefined);
  await emailGuest(accountId, fresh, "paid").catch((e) => console.error("guest email", e));
  return true;
}

/* ---------- emails to the guest ---------- */

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Tells the guest their booking is confirmed or a payment arrived, with links to the booking, agreement and invoice. Skipped if email isn't set up. */
export async function emailGuest(accountId: string, r: SiteRequest, why: "confirmed" | "paid") {
  if (!emailReady()) return;
  const s = await sdb();
  const [b] = await s<{ handle: string; settings: { name?: string } }[]>`select b.handle, b.settings from booking_sites b where b.account_id = ${accountId}`;
  const [p] = await s<{ name: string }[]>`select name from properties where id = ${r.property_id}`;
  if (!b) return;
  const host = b.settings?.name || "Your host";
  const base = `${mainOrigin()}/stay/${b.handle}/booking/${r.token}`;
  const cur = r.currency ?? "GBP";
  const left = Math.max(0, Number(r.total ?? 0) - Number(r.paid ?? 0));
  const head = why === "paid" ? `Thank you, we've received your payment` : `Your stay is confirmed`;
  const lines = [
    `Hi ${r.name.split(" ")[0]},`, "",
    `${head} for ${p?.name ?? "your stay"}: ${nice(r.check_in)} to ${nice(r.check_out)} (booking ${r.ref}).`,
    `Total ${money(Number(r.total ?? 0), cur)} · paid ${money(Number(r.paid ?? 0), cur)}${left > 0 ? ` · ${money(left, cur)} to pay` : " · paid in full"}.`, "",
    `Your booking: ${base}`, `Your invoice: ${base}/invoice`, ...(r.signed_at ? [`Your signed rental agreement: ${base}/agreement`] : []), "", host,
  ];
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#181425">
<p style="font-size:20px;font-weight:700;margin:0 0 16px">${esc(host)}</p>${lines.slice(0, 4).filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join("")}
<p><a href="${base}" style="display:inline-block;background:#6a3fd2;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:700">View your booking</a></p>
<p><a href="${base}/invoice">Invoice</a>${r.signed_at ? ` · <a href="${base}/agreement">Signed rental agreement</a>` : ""}</p></div>`;
  await sendEmail(r.email, `${head}: booking ${r.ref}`, lines.join("\n"), html);
}
