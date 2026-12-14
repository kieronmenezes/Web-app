import Stripe from "stripe";
import { db } from "./db";
import { HttpError } from "./errors";

/**
 * Host subscriptions through Stripe: a price per listing per month or year (see plans.ts), paid by card at sign-up. No free trial.
 * Needs STRIPE_SECRET_KEY. Status is refreshed from Stripe when a host's pages or guests use the account
 * (at most every 15 minutes), so no webhook setup is needed.
 */

import { checkListings } from "./listing-review";
import { PLANS, TRIAL_DAYS, DUPLICATE_PENCE, ROOM_QUOTE_OVER, SELF_SERVE_MAX, QUOTE_EMAIL, roomPence, roomPenceFor, separateRooms, ROOM_PRICE_CHANGE, planByKey, periodPence, isInterval, type Interval } from "./plans";
export { TRIAL_DAYS };
/** Per-listing price for one billing period (month or year): what they signed up at, else their package's price. */
export const accountPrice = (a: Pick<Account, "price_pence" | "plan_tier"> & { billing_interval?: string | null }) =>
  a.price_pence ?? periodPence(planByKey(a.plan_tier)?.pence ?? PLANS[1].pence, (a.billing_interval as Interval) || "month");
/** Per-listing price per month, for revenue figures. */
export const monthlyEquivalent = (a: Pick<Account, "price_pence" | "plan_tier"> & { billing_interval?: string | null }) =>
  a.billing_interval === "year" ? accountPrice(a) / 12 : accountPrice(a);
const intervalOf = (a: { billing_interval?: string | null }): Interval => (a.billing_interval === "year" ? "year" : "month");
/** "free": hosts who signed up while sign-ups are free. They use everything and are never charged. */
export const USABLE = ["free", "trialing", "active", "past_due"];
const SYNC_EVERY_MS = 15 * 60 * 1000;
/**
 * Booking-site connections (Repull) cost TrustiHost money for every listing switched on, so only hosts who have
 * actually paid can connect them: a running, paid subscription. Free and unpaid hosts can use everything else.
 */
export const paidForBookingSites = (a: Pick<Account, "is_owner" | "plan_status" | "stripe_subscription_id"> | null | undefined) =>
  !!a && (a.is_owner || (["active", "past_due"].includes(a.plan_status) && !!a.stripe_subscription_id));

export type Account = {
  id: string; name: string; is_owner: boolean; plan_status: string;
  trial_ends_at: Date | null; period_ends_at: Date | null; cancel_at: Date | null;
  stripe_customer_id: string | null; stripe_subscription_id: string | null; stripe_item_id: string | null;
  billed_quantity: number | null; had_trial: boolean; synced_at: Date | null; alert_calls: boolean;
  hostaway_account_id: string | null; hostaway_api_key_enc: string | null; created_at: Date;
  subdomain: string | null; db_name: string | null; contact_phone: string | null; emergency_phone: string | null; alert_mode: string;
  plan_tier: string | null; price_pence: number | null; billing_interval: string;
  wa_sid: string | null; wa_token_enc: string | null; wa_number: string | null; wa_last_hook_at: Date | null; wa_last_hook: string | null;
  stripe_extra_item_id: string | null; billed_extra: number | null; stripe_room_item_id: string | null; billed_rooms: number | null;
  paid_homes: number; paid_rooms: number; paid_dups: number;
  repull_api_key_enc: string | null; repull_hook_token: string | null; repull_webhook_id: string | null; repull_synced_at: Date | null; repull_error: string | null; repull_workspace_id: string | null; repull_push_calendar?: boolean;
};

let client: Stripe | null = null;

/** Strips spaces, line breaks and wrapping quotes that often come along when a key is pasted. */
const clean = (v: string | undefined) => (v || "").trim().replace(/^["']+|["']+$/g, "").trim();
const SECRET_NAMES = ["STRIPE_SECRET_KEY", "STRIPE_SECRET", "STRIPE_API_KEY", "STRIPE_KEY", "STRIPE_SK", "STRIPE_LIVE_SECRET_KEY", "STRIPE_TEST_SECRET_KEY"];
const PUBLIC_NAMES = ["STRIPE_PUBLISHABLE_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "STRIPE_PUBLIC_KEY", "NEXT_PUBLIC_STRIPE_PUBLIC_KEY", "STRIPE_PK"];
const isSecret = (v: string) => /^(sk|rk)_(live|test)_/.test(v);

/** The Stripe secret key, accepting the common alternative names a key might be saved under. */
export function stripeSecret(): string | null {
  for (const n of SECRET_NAMES) { const v = clean(process.env[n]); if (isSecret(v)) return v; }
  // A secret key saved under some other STRIPE_ name (e.g. pasted into the publishable slot).
  for (const [n, raw] of Object.entries(process.env)) if (/STRIPE/i.test(n)) { const v = clean(raw); if (isSecret(v)) return v; }
  return null;
}

/** What the site can see of the Stripe set-up: variable NAMES and key types only, never key values. */
export function stripeDiagnosis() {
  const names = Object.keys(process.env).filter(n => /STRIPE/i.test(n) && !/^STRIPE_API_(HOST|PORT)$/.test(n)).sort();
  const kind = (v: string) => /^(sk)_live_/.test(v) ? "live secret key" : /^sk_test_/.test(v) ? "test secret key"
    : /^rk_/.test(v) ? "restricted key" : /^pk_live_/.test(v) ? "live publishable key" : /^pk_test_/.test(v) ? "test publishable key"
    : /^whsec_/.test(v) ? "webhook signing secret" : !v ? "empty" : "not a Stripe key";
  const vars = names.map(n => ({ name: n, holds: kind(clean(process.env[n])) }));
  const problems: string[] = [];
  const secret = stripeSecret(), pub = publishableKey();
  if (!names.length) problems.push("The site can't see any Stripe variables. Redeploy after adding them (Vercel → Deployments → ⋯ → Redeploy), make sure Production is ticked, and check they're in this project.");
  for (const v of vars) {
    if (v.holds === "empty") problems.push(`${v.name} is empty. Paste the key into its value.`);
    if (v.holds === "not a Stripe key") problems.push(`${v.name} doesn't look like a Stripe key. Secret keys start with sk_live_ and publishable keys with pk_live_.`);
    if (/secret|restricted/i.test(v.holds) && /PUBLISHABLE|PUBLIC|_PK$/.test(v.name)) problems.push(`${v.name} holds a secret key. Put the pk_ key here instead, and the sk_ key in STRIPE_SECRET_KEY.`);
    if (/publishable/.test(v.holds) && !/PUBLISHABLE|PUBLIC|_PK$/.test(v.name)) problems.push(`${v.name} holds the publishable (pk_) key. The secret key (sk_live_…) is needed here: in Stripe, Developers → API keys → Secret key → Reveal.`);
  }
  if (names.length && !secret) problems.push("No secret key (sk_live_…) found. Add it as STRIPE_SECRET_KEY.");
  if (secret && !pub) problems.push("Add STRIPE_PUBLISHABLE_KEY (pk_live_…) too, so hosts pay on TrustiHost instead of Stripe's own page.");
  if (secret && pub && secret.includes("_live_") !== pub.includes("_live_")) problems.push("One key is a test key and the other is live. Use both from the same mode in Stripe.");
  return { connected: !!secret, mode: secret ? (secret.includes("_live_") ? "live" : "test") : null, vars, problems: [...new Set(problems)] };
}

/**
 * Stripe tax code for TrustiHost subscriptions: "Software as a service (SaaS), business use". Stripe needs one on every product
 * when Managed Payments (Stripe as seller, handling VAT) is on, and it gives Stripe Tax the right rate otherwise.
 */
const TAX_CODE = process.env.STRIPE_TAX_CODE?.trim() || "txcd_10103001";
/** Set STRIPE_MANAGED_PAYMENTS=off in Vercel to sell as yourself instead of through Stripe Managed Payments. */
const managedOff = () => /^(off|false|0|no)$/i.test(process.env.STRIPE_MANAGED_PAYMENTS?.trim() ?? "");

export const billingConfigured = () => !!stripeSecret();
export function stripe() {
  const key = stripeSecret();
  if (!key) throw new HttpError(503, "Payments aren't set up yet (no Stripe secret key found).");
  if (!client) {
    const host = process.env.STRIPE_API_HOST; // only for local testing against a mock
    client = new Stripe(key, host ? { host, protocol: "http", port: Number(process.env.STRIPE_API_PORT || 80) } : {});
  }
  return client;
}

export async function getAccount(id: string): Promise<Account | null> {
  const s = await db();
  const [a] = await s<Account[]>`select * from accounts where id = ${id}`;
  return a ?? null;
}

export const isUsable = (a: Account) => a.is_owner || USABLE.includes(a.plan_status);

/**
 * Listings shown to guests, split into homes, duplicates and rooms. Listings in the same Best Bookings group are one home
 * (the first pays the package price, the rest DUPLICATE_PENCE). A building let room by room is one home at the package
 * price, and every one of its rooms is charged on top at the package's room price.
 * A group or building that fails the same-home checks (lib/listing-review), or that TrustiHost rejected, is billed as
 * separate homes instead.
 */
export async function listingCounts(accountId: string) {
  const s = await db();
  // Rooms: on Complete each room is its own (cheaper) charge and the building isn't charged; on Starter and Pro a room is
  // just a listing. Hosts still on the old room price keep the old way (building once + each room).
  const [acc] = await s<{ legacy: boolean; plan_tier: string | null }[]>`select (created_at < ${ROOM_PRICE_CHANGE} and coalesce(billed_rooms, 0) > 0) as legacy, plan_tier from accounts where id = ${accountId}`;
  const legacyRooms = !!acc?.legacy;
  const roomsSeparate = legacyRooms || separateRooms(acc?.plan_tier);
  const [r] = await s<{ total: number; homes: number; dups: number; rooms: number }[]>`
    with p as (
      select p.id, p.home_group::text as g, lower(trim(p.building)) as b,
        (p.home_group is not null and not exists (select 1 from listing_reviews r where r.account_id = p.account_id and r.kind = 'home' and r.key = p.home_group::text
          and (r.decision = 'rejected' or (r.decision = 'auto' and r.flag is not null)))) as dup_ok,
        (${roomsSeparate} and p.home_group is null and trim(p.building) <> '' and not exists (select 1 from listing_reviews r where r.account_id = p.account_id and r.kind = 'building' and r.key = lower(trim(p.building))
          and (r.decision = 'rejected' or (r.decision = 'auto' and r.flag is not null)))) as room_ok
      from properties p where p.account_id = ${accountId} and p.active)
    select count(*)::int as total,
      count(distinct case when dup_ok then 'g:' || g when room_ok then (case when ${legacyRooms} then 'b:' || b end) else id::text end)::int as homes,
      (count(*) filter (where dup_ok) - count(distinct g) filter (where dup_ok))::int as dups,
      (count(*) filter (where room_ok))::int as rooms
    from p`;
  return { total: r.total, homes: r.homes, dups: r.dups, rooms: r.rooms, extras: r.dups + r.rooms, legacyRooms, roomsSeparate };
}

/**
 * What to bill: the listings the host chose to pay for, or the listings actually live, whichever is more.
 * So hosts can pay up front for the listings they're about to add, and are never under-billed when they add more.
 */
export async function billedCounts(a: Pick<Account, "id" | "paid_homes" | "paid_rooms" | "paid_dups">) {
  const c = await listingCounts(a.id);
  return {
    // Rooms on Starter and Pro are listings; on Complete (and old room-price accounts) they're counted as rooms.
    homes: Math.max(1, c.homes, (a.paid_homes ?? 0) + (c.roomsSeparate ? 0 : a.paid_rooms ?? 0)),
    rooms: c.roomsSeparate ? Math.max(c.rooms, a.paid_rooms ?? 0) : 0,
    dups: Math.max(c.dups, a.paid_dups ?? 0),
    live: c,
  };
}

/** Reads and checks the numbers a host typed for how many listings they're paying for. */
export function readPaidCounts(body: { homes?: unknown; rooms?: unknown; dups?: unknown }) {
  const n = (v: unknown, label: string, min: number, max: number, over: string) => {
    const x = v === undefined || v === null || v === "" ? min : Number(v);
    if (!Number.isInteger(x) || x < min) throw new HttpError(400, `${label} must be a whole number of ${min} or more.`);
    if (x > max) throw new HttpError(400, over);
    return x;
  };
  return {
    homes: n(body.homes, "Properties", 1, SELF_SERVE_MAX, `For more than ${SELF_SERVE_MAX} properties, email ${QUOTE_EMAIL} for a quote.`),
    rooms: n(body.rooms, "Rooms", 0, ROOM_QUOTE_OVER, `For more than ${ROOM_QUOTE_OVER} rooms, email ${QUOTE_EMAIL} for a quote with better pricing.`),
    dups: n(body.dups, "Duplicate listings", 0, SELF_SERVE_MAX, `For more than ${SELF_SERVE_MAX} duplicate listings, email ${QUOTE_EMAIL} for a quote.`),
  };
}

/** Host changes how many listings they pay for. Stripe follows straight away if their subscription is running. */
export async function setPaidCounts(a: Account, body: { homes?: unknown; rooms?: unknown; dups?: unknown }) {
  if (a.is_owner) throw new HttpError(400, "The TrustiHost account isn't billed.");
  const c = readPaidCounts(body);
  const s = await db();
  await s`update accounts set paid_homes = ${c.homes}, paid_rooms = ${c.rooms}, paid_dups = ${c.dups} where id = ${a.id}`;
  await syncQuantity(a.id, false, true); // extra listings are charged straight away
  return c;
}

export async function activeListings(accountId: string) {
  const s = await db();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from properties where account_id = ${accountId} and active`;
  return n;
}

/** The fixed-price duplicate and room items are told apart by their price; every package costs more than either. */
const unitOf = (it: Stripe.SubscriptionItem) => (it.price as { unit_amount?: number | null } | undefined)?.unit_amount ?? (it as unknown as { unit?: number }).unit;
const priced = (pence: number) => (it: Stripe.SubscriptionItem) => unitOf(it) === pence || unitOf(it) === periodPence(pence, "year");
const isDupItem = priced(DUPLICATE_PENCE);
const isMainItem = (sub: Stripe.Subscription) => (it: Stripe.SubscriptionItem) => it === sub.items.data.filter((x) => !isDupItem(x)).sort((x, y) => (unitOf(y) ?? 0) - (unitOf(x) ?? 0))[0];

/** Room prices depend on the package, so: the duplicate item has its own price, the package item is the dearest of the
 *  rest (every package costs more than its own room price), and the remaining one is the rooms item. */
function fromSub(sub: Stripe.Subscription) {
  const extra = sub.items.data.find(isDupItem) ?? null;
  const rest = sub.items.data.filter((it) => it !== extra).sort((x, y) => (unitOf(y) ?? 0) - (unitOf(x) ?? 0));
  const item = rest[0] ?? sub.items.data[0];
  const room = rest[1] ?? null;
  const periodEnd = (item as unknown as { current_period_end?: number })?.current_period_end
    ?? (sub as unknown as { current_period_end?: number }).current_period_end;
  return {
    status: sub.status,
    trialEnd: sub.trial_end ? new Date(sub.trial_end * 1000) : null,
    periodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
    cancelAt: sub.cancel_at ? new Date(sub.cancel_at * 1000) : null,
    itemId: item?.id ?? null,
    quantity: item?.quantity ?? null,
    extraId: extra?.id ?? null,
    extraQuantity: extra?.quantity ?? 0,
    roomId: room?.id ?? null,
    roomQuantity: room?.quantity ?? 0,
  };
}

async function saveSub(accountId: string, sub: Stripe.Subscription, customerId?: string) {
  const f = fromSub(sub);
  const s = await db();
  await s`update accounts set plan_status = ${f.status}, trial_ends_at = ${f.trialEnd}, period_ends_at = ${f.periodEnd},
    cancel_at = ${f.cancelAt}, stripe_subscription_id = ${sub.id}, stripe_item_id = ${f.itemId}, billed_quantity = ${f.quantity},
    stripe_extra_item_id = ${f.extraId}, billed_extra = ${f.extraQuantity}, stripe_room_item_id = ${f.roomId}, billed_rooms = ${f.roomQuantity},
    stripe_customer_id = coalesce(${customerId ?? null}, stripe_customer_id),
    had_trial = had_trial or ${!!f.trialEnd}, synced_at = now() where id = ${accountId}`;
}

/** Refreshes an account's plan from Stripe if it's been a while. Returns the latest account. */
export async function syncAccount(a: Account, force = false): Promise<Account> {
  if (a.is_owner || !a.stripe_subscription_id || !billingConfigured()) return a;
  if (!force && a.synced_at && Date.now() - new Date(a.synced_at).getTime() < SYNC_EVERY_MS) return a;
  try {
    const sub = await stripe().subscriptions.retrieve(a.stripe_subscription_id);
    await saveSub(a.id, sub);
    return (await getAccount(a.id)) ?? a;
  } catch (e) {
    console.error("stripe sync failed", e);
    return a; // keep the last known status if Stripe is unreachable
  }
}

/** Stripe's publishable key, needed to show the payment form on our own pages. Without it, hosts go to Stripe's page instead. */
export function publishableKey(): string | null {
  for (const n of PUBLIC_NAMES) { const v = clean(process.env[n]); if (/^pk_(live|test)_/.test(v)) return v; }
  for (const [n, raw] of Object.entries(process.env)) if (/STRIPE/i.test(n)) { const v = clean(raw); if (/^pk_(live|test)_/.test(v)) return v; }
  return null;
}

/**
 * Starts the subscription: Stripe Checkout takes a card, Apple Pay or Google Pay and the first payment.
 * "embedded" shows the payment form inside our sign-up/billing page; otherwise the host is sent to Stripe's page.
 * Which wallets appear follows Stripe Dashboard → Settings → Payment methods.
 */
export async function startCheckout(a: Account, email: string, origin: string, embedded = false, from: "billing" | "signup" = "billing"): Promise<{ url?: string; clientSecret?: string }> {
  // From sign-up, the host comes back to a page that finishes the card step before they've signed in.
  const back = from === "signup" ? `${origin}/signup/done?session_id={CHECKOUT_SESSION_ID}` : `${origin}/staff/billing?session_id={CHECKOUT_SESSION_ID}`;
  const cancel = from === "signup" ? `${origin}/signup/done?cancelled=1` : `${origin}/staff/billing?cancelled=1`;
  if (a.is_owner) throw new HttpError(400, "The TrustiHost account isn't billed.");
  if (a.stripe_subscription_id && USABLE.includes(a.plan_status)) throw new HttpError(409, "You already have a subscription. Use Manage billing to change it.");
  const st = stripe();
  let customer = a.stripe_customer_id;
  if (!customer) {
    customer = (await st.customers.create({ email, name: a.name, metadata: { account_id: a.id } })).id;
    const s = await db();
    await s`update accounts set stripe_customer_id = ${customer} where id = ${a.id}`;
  }
  await checkListings(a.id).catch((e) => console.error("listing check failed", e));
  const counts = await billedCounts(a);
  const quantity = counts.homes;
  const plan = planByKey(a.plan_tier) ?? PLANS[1];
  const session = await st.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: a.id,
    line_items: [{
      quantity,
      price_data: {
        currency: "gbp",
        unit_amount: periodPence(plan.pence, intervalOf(a)),
        recurring: { interval: intervalOf(a) },
        product_data: { name: `TrustiHost ${plan.name} (per listing)`, tax_code: TAX_CODE },
      },
    }, ...([[counts.dups, DUPLICATE_PENCE, DUP_NAME], [counts.rooms, roomPence(plan.key), ROOM_NAME]] as const).filter(([n]) => n > 0).map(([n, pence, name]) => ({
      quantity: n,
      price_data: {
        currency: "gbp",
        unit_amount: periodPence(pence, intervalOf(a)),
        recurring: { interval: intervalOf(a) },
        product_data: { name, tax_code: TAX_CODE },
      },
    }))],
    subscription_data: { metadata: { account_id: a.id, plan: plan.key } },
    payment_method_collection: "always",
    allow_promotion_codes: true,
    ...(managedOff() ? { managed_payments: { enabled: false } } : {}),
    ...(embedded
      ? { ui_mode: "embedded_page" as const, return_url: back }
      : { success_url: back, cancel_url: cancel }),
  });
  if (embedded) {
    if (!session.client_secret) throw new HttpError(502, "Stripe didn't return a payment form. Try again.");
    return { clientSecret: session.client_secret };
  }
  if (!session.url) throw new HttpError(502, "Stripe didn't return a checkout page. Try again.");
  return { url: session.url };
}

/** Called when the host comes back from Stripe Checkout. */
export async function completeCheckout(a: Account, sessionId: string) {
  const st = stripe();
  const session = await st.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
  if (session.client_reference_id !== a.id) throw new HttpError(403, "That payment session belongs to a different account.");
  const sub = session.subscription;
  if (!sub || typeof sub === "string") throw new HttpError(409, "Stripe hasn't finished setting up the subscription. Refresh in a moment.");
  await saveSub(a.id, sub, typeof session.customer === "string" ? session.customer : session.customer?.id);
  const unit = ((sub.items.data.find(isMainItem(sub)) ?? sub.items.data[0])?.price as { unit_amount?: number | null } | undefined)?.unit_amount ?? (planByKey(a.plan_tier) ? periodPence(planByKey(a.plan_tier)!.pence, intervalOf(a)) : null);
  const s = await db();
  await s`update accounts set price_pence = ${unit}, plan_tier = coalesce(plan_tier, 'pro') where id = ${a.id}`;
}

/**
 * Finishes the card step from sign-up, before the host has signed in. Safe without a session:
 * the account comes from Stripe's own record of the checkout, and the session ID is unguessable.
 */
export async function completeSignupCheckout(sessionId: string) {
  const session = await stripe().checkout.sessions.retrieve(sessionId);
  const a = session.client_reference_id ? await getAccount(session.client_reference_id) : null;
  if (!a) throw new HttpError(404, "We couldn't find the account for that payment.");
  await completeCheckout(a, sessionId);
  const s = await db();
  const [t] = await s<{ email: string }[]>`select email from technicians where account_id = ${a.id} and is_admin order by created_at limit 1`;
  return { email: t?.email ?? "" };
}

/** Owner: every host on a free account is asked for a card next time they open TrustiHost. */
export async function requireCardFromFreeHosts() {
  const s = await db();
  const r = await s`update accounts set plan_status = 'incomplete' where plan_status = 'free' and not is_owner`;
  return r.count;
}

/** Moves a host between packages (Pro ⇄ Complete). Takes effect now, with the part-month difference on the next bill. */
export async function changePlan(a: Account, planKey: string) {
  const plan = PLANS.find((p) => p.key === planKey && p.buyable);
  if (!plan) throw new HttpError(400, "That package isn't available.");
  if (a.plan_tier === plan.key) return;
  if (a.stripe_item_id && USABLE.includes(a.plan_status)) {
    const st = stripe();
    const item = await st.subscriptionItems.retrieve(a.stripe_item_id);
    const product = typeof item.price.product === "string" ? item.price.product : item.price.product.id;
    await st.subscriptionItems.update(a.stripe_item_id, {
      price_data: { currency: "gbp", product, unit_amount: periodPence(plan.pence, intervalOf(a)), recurring: { interval: intervalOf(a) } },
      proration_behavior: "create_prorations",
    });
    // Rooms are priced by package too.
    if (a.stripe_room_item_id) {
      const ri = await st.subscriptionItems.retrieve(a.stripe_room_item_id);
      const rp = typeof ri.price.product === "string" ? ri.price.product : ri.price.product.id;
      await st.subscriptionItems.update(a.stripe_room_item_id, {
        price_data: { currency: "gbp", product: rp, unit_amount: periodPence(plan.roomPence, intervalOf(a)), recurring: { interval: intervalOf(a) } },
        proration_behavior: "create_prorations",
      });
    }
  }
  const s = await db();
  await s`update accounts set plan_tier = ${plan.key}, price_pence = ${periodPence(plan.pence, intervalOf(a))} where id = ${a.id}`;
}

/** Opens Stripe's billing page where hosts update their card, see invoices or cancel. */
export async function portalUrl(a: Account, origin: string) {
  if (!a.stripe_customer_id) throw new HttpError(409, "Start your subscription first.");
  const s = await stripe().billingPortal.sessions.create({ customer: a.stripe_customer_id, return_url: `${origin}/staff/billing` });
  return s.url;
}

const DUP_NAME = "TrustiHost duplicate listing (same home)";
const ROOM_NAME = "TrustiHost room (building let room by room)";

/** Adds, changes or removes one fixed-price item (duplicates or rooms) on a subscription. */
async function syncItem(a: Account, n: number, itemId: string | null, billed: number | null, pence: number, name: string, cols: { id: "stripe_extra_item_id" | "stripe_room_item_id"; qty: "billed_extra" | "billed_rooms" }, payNow = false) {
  if (n === (billed ?? 0) && (n > 0) === !!itemId) return;
  const st = stripe(), s = await db();
  // More listings chosen by the host: charge the part-month now, before they go live on the booking sites.
  const up = payNow && n > (billed ?? 0) ? "always_invoice" as const : "create_prorations" as const;
  if (n > 0 && itemId) {
    await st.subscriptionItems.update(itemId, { quantity: n, proration_behavior: up });
    await s`update accounts set ${s(cols.qty)} = ${n} where id = ${a.id}`;
  } else if (n > 0) {
    const product = await st.products.create({ name, tax_code: TAX_CODE });
    const item = await st.subscriptionItems.create({
      subscription: a.stripe_subscription_id!, quantity: n, proration_behavior: up,
      price_data: { currency: "gbp", product: product.id, unit_amount: periodPence(pence, intervalOf(a)), recurring: { interval: intervalOf(a) } },
    });
    await s`update accounts set ${s(cols.id)} = ${item.id}, ${s(cols.qty)} = ${n} where id = ${a.id}`;
  } else if (itemId) {
    await st.subscriptionItems.del(itemId, { proration_behavior: "create_prorations" });
    await s`update accounts set ${s(cols.id)} = null, ${s(cols.qty)} = 0 where id = ${a.id}`;
  }
}

/** Keeps Stripe in step with the listings shown to guests: one package price per home (minimum 1), plus fixed prices for duplicates and rooms. */
export async function syncQuantity(accountId: string, recheck = false, payNow = false) {
  try {
    const a = await getAccount(accountId);
    if (!a || a.is_owner || !a.stripe_item_id || !a.stripe_subscription_id || !billingConfigured() || !USABLE.includes(a.plan_status) || a.plan_status === "free") return;
    await checkListings(accountId, recheck).catch((e) => console.error("listing check failed", e));
    const { homes, dups, rooms } = await billedCounts(a);
    const st = stripe();
    const s = await db();
    const quantity = homes;
    if (quantity !== a.billed_quantity) {
      await st.subscriptionItems.update(a.stripe_item_id, { quantity, proration_behavior: payNow && quantity > (a.billed_quantity ?? 0) ? "always_invoice" : "create_prorations" });
      await s`update accounts set billed_quantity = ${quantity} where id = ${accountId}`;
    }
    await syncItem(a, dups, a.stripe_extra_item_id, a.billed_extra, DUPLICATE_PENCE, DUP_NAME, { id: "stripe_extra_item_id", qty: "billed_extra" }, payNow);
    await syncItem(a, rooms, a.stripe_room_item_id, a.billed_rooms, roomPenceFor(a), ROOM_NAME, { id: "stripe_room_item_id", qty: "billed_rooms" }, payNow);
  } catch (e) {
    console.error("couldn't update listing count in Stripe", e);
  }
}

/** Guests can only start new reports while the host's subscription or trial is running. */
export async function reportingOpen(accountId: string) {
  const a = await getAccount(accountId);
  return !!a && isUsable(await syncAccount(a));
}
export async function requireReportingOpen(accountId: string) {
  if (!(await reportingOpen(accountId))) throw new HttpError(403, "Reporting is paused for this property. Please contact your host directly.");
}

export function originOf(req: Request) {
  return (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, "");
}

/* ---------- charging switch and package choice ---------- */

/** Once Stripe is set up, every new host pays by card at sign-up. */
export const chargingOn = async () => billingConfigured();

const running = (a: Account) => !!a.stripe_subscription_id && USABLE.includes(a.plan_status) && a.plan_status !== "free";

/** Host picks package and monthly/yearly before they have a running subscription (or while free). */
export async function choosePackage(a: Account, planKey: unknown, billing: unknown) {
  if (a.is_owner) throw new HttpError(400, "The TrustiHost account isn't billed.");
  const plan = PLANS.find((p) => p.key === planKey && p.buyable);
  if (!plan) throw new HttpError(400, "That package isn't available.");
  const interval: Interval = isInterval(billing) ? billing : intervalOf(a);
  if (running(a)) {
    if (interval !== intervalOf(a)) throw new HttpError(409, "To switch between monthly and yearly, use Manage billing or contact TrustiHost.");
    return changePlan(a, plan.key);
  }
  const s = await db();
  await s`update accounts set plan_tier = ${plan.key}, billing_interval = ${interval}, price_pence = ${periodPence(plan.pence, interval)} where id = ${a.id}`;
}

/** Owner: start charging a free host (they pay by card next time they open TrustiHost), or let a host use TrustiHost free. */
export async function setHostCharging(accountId: string, charge: boolean) {
  const a = await getAccount(accountId);
  if (!a) throw new HttpError(404, "Host not found.");
  if (a.is_owner) throw new HttpError(400, "The TrustiHost account isn't billed.");
  const s = await db();
  if (charge) {
    if (a.plan_status !== "free") throw new HttpError(409, "This host is already on a paid plan.");
    await s`update accounts set plan_status = 'incomplete' where id = ${a.id}`;
  } else {
    if (running(a)) throw new HttpError(409, "This host has a running subscription. Cancel it in Stripe first, then make them free.");
    await s`update accounts set plan_status = 'free' where id = ${a.id}`;
  }
}
