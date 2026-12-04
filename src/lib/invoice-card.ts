import type Stripe from "stripe";
import type { Staff } from "./auth";
import { bad } from "./http";
import { HttpError } from "./errors";
import { billingConfigured, getAccount, stripe } from "./billing";
import { isHostSide } from "./crew-messages";
import { send } from "./notifications";
import { COLS, getInvoice, idb, money, type InvoiceRow } from "./invoices";

/**
 * Card payments for cleaner invoices, through Stripe Connect.
 *
 * Each cleaner connects their own Stripe account. A host's card payment is made directly on the cleaner's account
 * (a "direct charge"), so the money goes to the cleaner's bank, Stripe's card fee comes out of the cleaner's
 * payment, and TrustiHost never holds the money. The cleaner's account is a full Stripe account, so refunds and
 * disputes are between the cleaner and Stripe.
 */

const loginsOf = (me: Staff) => (me.links?.length ? me.links : [me.id]);
const MIN: Record<string, number> = { GBP: 30, EUR: 50, USD: 50 }; // Stripe's smallest card payment

/** Turns Stripe's errors into something a cleaner or host can act on. */
function friendly(e: unknown, what: string): never {
  if (e instanceof HttpError) throw e;
  const err = e as { message?: string; type?: string };
  console.error(`stripe ${what} failed`, err?.message ?? e);
  if (/connect/i.test(err?.message ?? "") && /sign(ed)? up|platform|enable/i.test(err?.message ?? ""))
    throw new HttpError(503, "Card payments aren't switched on for TrustiHost yet. Please try again later.");
  throw new HttpError(502, "Stripe couldn't be reached just now. Please try again in a moment.");
}

/* ---------- cleaner: connecting their Stripe account ---------- */

type CardRow = { stripe_account: string | null; card_ready: boolean };
async function cardRowOf(staffIds: string[]): Promise<CardRow | null> {
  const s = await idb();
  const [r] = await s<CardRow[]>`select stripe_account, card_ready from invoice_profiles where staff_id = any(${staffIds}) and stripe_account is not null
    order by card_ready desc, updated_at desc limit 1`;
  return r ?? null;
}

export type CardStatus = { available: boolean; connected: boolean; ready: boolean; needsMore: boolean };

/** Where the cleaner is with card payments. Checks Stripe for the latest, since setup happens on Stripe's pages. */
export async function cardStatus(me: Staff): Promise<CardStatus> {
  if (!billingConfigured()) return { available: false, connected: false, ready: false, needsMore: false };
  const r = await cardRowOf(loginsOf(me));
  if (!r?.stripe_account) return { available: true, connected: false, ready: false, needsMore: false };
  let acct: Stripe.Account;
  try { acct = await stripe().accounts.retrieve(r.stripe_account); } catch (e) { friendly(e, "account check"); }
  const ready = !!acct.charges_enabled;
  if (ready !== r.card_ready) {
    const s = await idb();
    await s`update invoice_profiles set card_ready = ${ready} where staff_id = any(${loginsOf(me)}) and stripe_account = ${r.stripe_account}`;
  }
  return { available: true, connected: true, ready, needsMore: !ready };
}

/** Makes the cleaner's Stripe account (once) and returns Stripe's page where they add their bank and ID details. */
export async function startCardSetup(me: Staff, origin: string): Promise<string> {
  if (!me.cleaning_only) bad("Only cleaners can set up card payments.", 403);
  if (!billingConfigured()) bad("Card payments aren't available yet.", 503);
  const s = await idb();
  let account = (await cardRowOf(loginsOf(me)))?.stripe_account ?? null;
  if (!account) {
    const [p] = await s<{ data: { business?: string; email?: string } }[]>`select data from invoice_profiles where staff_id = any(${loginsOf(me)}) order by updated_at desc limit 1`;
    let acct: Stripe.Account;
    try {
      acct = await stripe().accounts.create({
        // The cleaner's own Stripe account: they pay Stripe's fees on their payments and Stripe handles any losses.
        controller: { stripe_dashboard: { type: "full" }, fees: { payer: "account" }, losses: { payments: "stripe" }, requirement_collection: "stripe" },
        email: p?.data?.email || me.email,
        business_profile: { name: p?.data?.business || me.name, product_description: "Holiday let cleaning" },
        metadata: { trustihost_login: me.id },
      });
    } catch (e) { friendly(e, "account create"); }
    // Keep the same account on every host login, so it's one Stripe account for all their hosts.
    for (const id of loginsOf(me)) await s`insert into invoice_profiles (staff_id, stripe_account) values (${id}, ${acct.id})
      on conflict (staff_id) do update set stripe_account = coalesce(invoice_profiles.stripe_account, excluded.stripe_account)`;
    account = (await cardRowOf(loginsOf(me)))?.stripe_account ?? acct.id;
  }
  try {
    const link = await stripe().accountLinks.create({
      account, type: "account_onboarding",
      refresh_url: `${origin}/cleaning/invoices/details?card=retry`,
      return_url: `${origin}/cleaning/invoices/details?card=back`,
    });
    return link.url;
  } catch (e) { friendly(e, "account link"); }
}

/* ---------- host: paying an invoice ---------- */

/** Can this invoice be paid by card? (The cleaner has finished setting up card payments.) */
export async function acceptsCard(row: InvoiceRow) {
  if (!billingConfigured() || row.status !== "sent" || Number(row.total) < (MIN[row.currency] ?? 50)) return false;
  return !!(await cardRowOf([row.cleaner_id]))?.card_ready;
}

/** Opens a Stripe payment page for the invoice, on the cleaner's own account. Reuses one that's still open. */
export async function payByCard(me: Staff, id: string, origin: string): Promise<{ url?: string; paid?: boolean }> {
  const { row } = await getInvoice(me, id);
  if (!isHostSide(me)) bad("Only the host can pay an invoice.", 403);
  if (row.status === "paid") return { paid: true };
  if (row.status !== "sent") bad("This invoice can't be paid.", 409);
  if (Number(row.total) < (MIN[row.currency] ?? 50)) bad("This invoice is too small to pay by card.", 409);
  const card = await cardRowOf([row.cleaner_id]);
  if (!card?.stripe_account) bad("This cleaner hasn't set up card payments yet. Pay them another way and mark it as paid.", 409);
  const st = stripe();
  const opts = { stripeAccount: card.stripe_account };
  try {
    const acct = await st.accounts.retrieve(card.stripe_account);
    if (!acct.charges_enabled) bad("This cleaner's card payments aren't ready yet. Pay them another way and mark it as paid.", 409);
    if (row.pay_session && row.pay_account) {
      const old = await st.checkout.sessions.retrieve(row.pay_session, {}, { stripeAccount: row.pay_account });
      if (old.status === "complete") { await confirmCardPayment(id); return { paid: true }; }
      if (old.status === "open" && row.pay_account === card.stripe_account && old.amount_total === Number(row.total) && old.url) return { url: old.url };
      if (old.status === "open") await st.checkout.sessions.expire(row.pay_session, {}, { stripeAccount: row.pay_account }).catch(() => {});
    }
    const business = row.sender?.business || "your cleaner";
    const session = await st.checkout.sessions.create({
      mode: "payment",
      line_items: [{ quantity: 1, price_data: { currency: row.currency.toLowerCase(), unit_amount: Number(row.total), product_data: { name: `Invoice ${row.number}`, description: `From ${business}` } } }],
      client_reference_id: row.id,
      metadata: { invoice_id: row.id, trustihost: "cleaner_invoice" },
      payment_intent_data: { description: `Invoice ${row.number}`, metadata: { invoice_id: row.id } },
      customer_email: me.email || undefined,
      success_url: `${origin}/cleaning/invoices/${row.id}?card={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/cleaning/invoices/${row.id}`,
    }, opts);
    const s = await idb();
    await s`update crew_invoices set pay_session = ${session.id}, pay_account = ${card.stripe_account}, paid_by = ${me.id}, updated_at = now() where id = ${row.id} and status = 'sent'`;
    if (!session.url) bad("Stripe didn't return a payment page. Try again.", 502);
    return { url: session.url };
  } catch (e) { friendly(e, "checkout"); }
}

/**
 * Checks with Stripe whether the invoice's card payment went through, and if so marks it paid and tells the cleaner.
 * Safe to call any number of times. Returns true if the invoice is (now) paid by card.
 */
export async function confirmCardPayment(id: string): Promise<boolean> {
  const s = await idb();
  const [row] = await s<InvoiceRow[]>`select ${COLS(s)} from crew_invoices where id = ${id}`;
  if (!row?.pay_session || !row.pay_account) return false;
  if (row.status === "paid") return row.paid_by_card;
  let session: Stripe.Checkout.Session;
  try { session = await stripe().checkout.sessions.retrieve(row.pay_session, {}, { stripeAccount: row.pay_account }); }
  catch (e) { console.error("stripe session check failed", (e as Error).message); return false; }
  const ok = session.payment_status === "paid" && session.metadata?.invoice_id === row.id
    && session.amount_total === Number(row.total) && session.currency === row.currency.toLowerCase();
  if (!ok) return false;
  const [done] = await s<{ id: string }[]>`update crew_invoices set status = 'paid', paid_at = now(), paid_note = 'Paid by card', paid_by_card = true, updated_at = now()
    where id = ${id} and status <> 'paid' returning id`;
  if (done) {
    const host = (await getAccount(row.account_id))?.name ?? "Your host";
    await send(row.account_id, [row.cleaner_id], {
      kind: "invoice_paid", title: `${host} paid invoice ${row.number} by card`,
      body: `${money(Number(row.total), row.currency)} is on its way to your bank through Stripe (less Stripe's card fee).`,
      url: `/cleaning/invoices/${id}`,
    }, { textLink: "main" });
  }
  return true;
}

/** Closes an open card payment page (the invoice was taken back, cancelled or paid another way). True if it had already been paid. */
export async function closeCardPayment(row: InvoiceRow): Promise<boolean> {
  if (!row.pay_session || !row.pay_account) return false;
  if (await confirmCardPayment(row.id)) return true;
  try {
    const st = stripe();
    const sess = await st.checkout.sessions.retrieve(row.pay_session, {}, { stripeAccount: row.pay_account });
    if (sess.status === "open") await st.checkout.sessions.expire(row.pay_session, {}, { stripeAccount: row.pay_account });
    else if (sess.status === "complete" && sess.payment_status !== "unpaid") return await confirmCardPayment(row.id);
  } catch (e) { console.error("stripe session close failed", (e as Error).message); }
  return false;
}

/** For the host's list: catch card payments where the host closed the page before coming back. */
export async function confirmPending(rows: InvoiceRow[]) {
  const pending = rows.filter((r) => r.status === "sent" && r.pay_session).slice(0, 10);
  if (!pending.length) return false;
  const res = await Promise.all(pending.map((r) => confirmCardPayment(r.id).catch(() => false)));
  return res.some(Boolean);
}
