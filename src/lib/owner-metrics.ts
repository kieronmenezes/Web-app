import { db } from "./db";
import { tenantDb } from "./tenant";
import { billingConfigured, listingCounts, monthlyEquivalent, stripe } from "./billing";
import { DUPLICATE_PENCE, roomPenceFor, PLANS, periodPence } from "./plans";
import { repullOverview } from "./repull-slots";

/**
 * Figures for the TrustiHost Owner Portal: revenue, listings, customers and how much each tool is used.
 * Usage lives in each host's own database, so it's counted there. Stripe gives the money actually collected.
 */

const PAYING = ["active", "past_due"];
const DAY = 86400000;

export type HostUsage = {
  reports30: number; aiSolved30: number; fixed30: number; cleansDone30: number; cleansUpcoming: number;
  calendars: number; bookings30: number; upcomingBookings: number; lastActivity: string | null;
};

const zero = (): HostUsage => ({ reports30: 0, aiSolved30: 0, fixed30: 0, cleansDone30: 0, cleansUpcoming: 0, calendars: 0, bookings30: 0, upcomingBookings: 0, lastActivity: null });

/** Counts one table, returning 0 if the host hasn't used that tool yet (its table may not exist). */
async function count(q: () => Promise<{ n: number }[]>) {
  try { return (await q())[0]?.n ?? 0; } catch { return 0; }
}
async function latest(q: () => Promise<{ d: Date | null }[]>) {
  try { return (await q())[0]?.d ?? null; } catch { return null; }
}

async function usageFor(accountId: string): Promise<HostUsage> {
  const s = await db();
  const ids = (await s<{ id: string }[]>`select id from properties where account_id = ${accountId}`).map((p) => p.id);
  if (!ids.length) return zero();
  let t: Awaited<ReturnType<typeof tenantDb>>;
  try { t = await tenantDb(accountId); } catch { return zero(); }
  const [reports30, aiSolved30, fixed30, cleansDone30, cleansUpcoming, calendars, bookings30, upcomingBookings, d1, d2, d3] = await Promise.all([
    count(() => t<{ n: number }[]>`select count(*)::int n from issues where property_id = any(${ids}) and created_at > now() - interval '30 days'`),
    count(() => t<{ n: number }[]>`select count(*)::int n from issues where property_id = any(${ids}) and status = 'resolved' and created_at > now() - interval '30 days'`),
    count(() => t<{ n: number }[]>`select count(*)::int n from issues where property_id = any(${ids}) and closed_at > now() - interval '30 days' and status = 'fixed'`),
    count(() => t<{ n: number }[]>`select count(*)::int n from cleans where property_id = any(${ids}) and status = 'done' and finished_at > now() - interval '30 days'`),
    count(() => t<{ n: number }[]>`select count(*)::int n from cleans where property_id = any(${ids}) and status in ('scheduled','in_progress') and scheduled_date >= current_date`),
    count(() => t<{ n: number }[]>`select count(*)::int n from calendar_feeds where property_id = any(${ids})`),
    count(() => t<{ n: number }[]>`select count(*)::int n from bookings where property_id = any(${ids}) and kind = 'booking' and created_at > now() - interval '30 days'`),
    count(() => t<{ n: number }[]>`select count(*)::int n from bookings where property_id = any(${ids}) and kind = 'booking' and check_in >= current_date`),
    latest(() => t<{ d: Date | null }[]>`select max(created_at) d from issues where property_id = any(${ids})`),
    latest(() => t<{ d: Date | null }[]>`select max(coalesce(finished_at, started_at)) d from cleans where property_id = any(${ids})`),
    latest(() => s<{ d: Date | null }[]>`select max(last_login_at) d from technicians where account_id = ${accountId}`),
  ]);
  const dates = [d1, d2, d3].filter(Boolean).map((d) => new Date(d!).getTime());
  return { reports30, aiSolved30, fixed30, cleansDone30, cleansUpcoming, calendars, bookings30, upcomingBookings, lastActivity: dates.length ? new Date(Math.max(...dates)).toISOString() : null };
}

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
function lastMonths(n: number) {
  const out: string[] = []; const now = new Date();
  for (let i = n - 1; i >= 0; i--) out.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
  return out;
}

/** Money Stripe actually collected, by month, for the last 6 months (pence). Null when Stripe isn't set up or can't be reached. */
let moneyError: string | null = null;
async function collected() {
  moneyError = null;
  if (!billingConfigured()) { moneyError = "missing"; return null; }
  const months = lastMonths(6);
  const since = Math.floor(Date.UTC(Number(months[0].slice(0, 4)), Number(months[0].slice(5)) - 1, 1) / 1000);
  const byMonth: Record<string, number> = Object.fromEntries(months.map((m) => [m, 0]));
  let last30 = 0; let n = 0;
  try {
    for await (const inv of stripe().invoices.list({ status: "paid", created: { gte: since }, limit: 100 })) {
      if (++n > 2000) break;
      const paid = inv.amount_paid ?? 0;
      const at = new Date(((inv.status_transitions?.paid_at ?? inv.created) as number) * 1000);
      const k = monthKey(at); if (k in byMonth) byMonth[k] += paid;
      if (Date.now() - at.getTime() < 30 * DAY) last30 += paid;
    }
  } catch (e) {
    console.error("couldn't read Stripe invoices", e);
    const msg = e instanceof Error ? e.message : String(e);
    // Stripe's message never includes the full key, but trim anything key-shaped just in case.
    moneyError = msg.replace(/(sk|rk|pk)_(live|test)_[A-Za-z0-9*]+/g, "$1_$2_…").slice(0, 300);
    return null;
  }
  return { months: months.map((m) => ({ month: m, pence: byMonth[m] })), last30, thisMonth: byMonth[months[months.length - 1]] };
}

type CalendlyDemo = { start: string; end: string; name: string; email: string; status: string; joinUrl: string | null; answers: { q: string; a: string }[] };

/** Demos booked through Calendly (upcoming and the last 30 days). Needs CALENDLY_API_TOKEN. */
export async function calendlyDemos(): Promise<{ connected: boolean; error?: string; demos: CalendlyDemo[] }> {
  const token = process.env.CALENDLY_API_TOKEN?.trim();
  if (!token) return { connected: false, demos: [] };
  const base = process.env.CALENDLY_API_BASE || "https://api.calendly.com"; // only changed for local testing
  const get = async (url: string) => {
    const r = await fetch(url.startsWith("http") ? url : base + url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!r.ok) throw new Error(r.status === 401 ? "Calendly didn't accept the token. Create a new one and update CALENDLY_API_TOKEN." : `Calendly error ${r.status}`);
    return r.json();
  };
  try {
    const me = await get("/users/me");
    const min = new Date(Date.now() - 30 * DAY).toISOString();
    const ev = await get(`/scheduled_events?user=${encodeURIComponent(me.resource.uri)}&min_start_time=${encodeURIComponent(min)}&count=100&sort=start_time:desc`);
    const events = (ev.collection ?? []).slice(0, 60) as { uri: string; start_time: string; end_time: string; status: string; location?: { join_url?: string } }[];
    const demos = await Promise.all(events.map(async (e) => {
      const inv = await get(`${e.uri}/invitees?count=10`).catch(() => ({ collection: [] }));
      const i = inv.collection?.[0] ?? {};
      return { start: e.start_time, end: e.end_time, status: e.status, name: i.name ?? "–", email: i.email ?? "", joinUrl: e.location?.join_url ?? null,
        answers: (i.questions_and_answers ?? []).map((x: { question: string; answer: string }) => ({ q: x.question, a: x.answer })) };
    }));
    return { connected: true, demos };
  } catch (e) {
    return { connected: true, error: (e as Error).message.startsWith("Calendly") ? (e as Error).message : "Couldn't reach Calendly right now.", demos: [] };
  }
}

type AccRow = {
  id: string; name: string; is_owner: boolean; db_name: string | null; subdomain: string | null; plan_tier: string | null; price_pence: number | null;
  billing_interval: string; plan_status: string; trial_ends_at: Date | null; period_ends_at: Date | null; cancel_at: Date | null; created_at: Date;
  billed_quantity: number | null; billed_extra: number | null; billed_rooms: number | null; stripe_subscription_id: string | null; contact_phone: string | null; listings: number; all_properties: number; team: number; cleaners: number;
  admin_email: string | null; admin_name: string | null; admin_phone: string | null; interest: string[];
};

export async function ownerMetrics() {
  const s = await db();
  const accounts = await s<AccRow[]>`
    select a.id, a.name, a.is_owner, a.db_name, a.subdomain, a.plan_tier, a.price_pence, a.billing_interval, a.plan_status, a.trial_ends_at, a.period_ends_at,
      a.cancel_at, a.created_at, a.billed_quantity, a.billed_extra, a.billed_rooms, a.stripe_subscription_id, a.contact_phone,
      (select count(*)::int from properties p where p.account_id = a.id and p.active) as listings,
      (select count(*)::int from properties p where p.account_id = a.id) as all_properties,
      (select count(*)::int from technicians t where t.account_id = a.id and t.active) as team,
      (select count(*)::int from technicians t where t.account_id = a.id and t.active and t.is_cleaner) as cleaners,
      (select t.email from technicians t where t.account_id = a.id and t.is_admin order by t.created_at limit 1) as admin_email,
      (select t.name from technicians t where t.account_id = a.id and t.is_admin order by t.created_at limit 1) as admin_name,
      (select t.phone from technicians t where t.account_id = a.id and t.is_admin order by t.created_at limit 1) as admin_phone,
      (select coalesce(array_agg(pi.portal order by pi.portal), '{}') from portal_interest pi where pi.account_id = a.id) as interest
    from accounts a order by a.is_owner desc, a.created_at desc`;

  const hosts = await Promise.all(accounts.map(async (a) => {
    const perListing = monthlyEquivalent({ price_pence: a.price_pence , plan_tier: a.plan_tier, billing_interval: a.billing_interval });
    const counts = await listingCounts(a.id);
    const billed = Math.max(1, a.billed_quantity ?? counts.homes);
    const dups = a.stripe_subscription_id ? (a.billed_extra ?? 0) : counts.dups;
    const rooms = a.stripe_subscription_id ? (a.billed_rooms ?? 0) : counts.rooms;
    const usage = await usageFor(a.id);
    const fixed = (pence: number) => (a.billing_interval === "year" ? periodPence(pence, "year") / 12 : pence);
    return { ...a, perListing, billed, extras: dups + rooms, monthly: a.is_owner ? 0 : perListing * billed + fixed(DUPLICATE_PENCE) * dups + fixed(roomPenceFor(a)) * rooms, usage };
  }));

  const customers = hosts.filter((h) => !h.is_owner);
  const paying = customers.filter((h) => PAYING.includes(h.plan_status));
  const trials = customers.filter((h) => h.plan_status === "trialing");
  const ended = customers.filter((h) => ["canceled", "unpaid", "incomplete_expired"].includes(h.plan_status));
  const mrr = paying.reduce((t, h) => t + h.monthly, 0);
  const months = lastMonths(6);
  const signups = months.map((m) => ({ month: m, count: customers.filter((h) => monthKey(new Date(h.created_at)) === m).length }));
  const byPlan = PLANS.map((p) => {
    const on = paying.filter((h) => (h.plan_tier ?? "pro") === p.key);
    return { key: p.key, name: p.name, hosts: on.length, listings: on.reduce((t, h) => t + h.billed, 0), monthly: on.reduce((t, h) => t + h.monthly, 0) };
  });
  const sum = (k: keyof HostUsage) => customers.reduce((t, h) => t + (h.usage[k] as number), 0);
  const ownUsage = hosts.find((h) => h.is_owner)?.usage;
  // Outside services (Repull, Stripe, Calendly) can be slow or rate-limited: never let one hold the whole portal up.
  const within = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>((ok) => setTimeout(() => { console.warn("owner metrics: slow part skipped"); ok(fallback); }, ms))]);
  const [repull, money, demosRows, waitlist, calendly] = await Promise.all([
    within(repullOverview().catch((e) => { console.error("repull overview failed", e); return null; }), 12_000, null),
    within(collected(), 15_000, null),
    s`select id, name, email, phone, company, listings, best_time, message, created_at from demo_requests order by created_at desc limit 500`,
    s`select plan, name, email, company, listings, created_at from waitlist order by created_at desc limit 500`,
    within(calendlyDemos(), 10_000, { connected: true, error: "Calendly was slow to answer. Press Refresh.", demos: [] }),
  ]);
  const decided = paying.length + ended.length;

  return {
    totals: {
      mrr, arr: mrr * 12, pipeline: trials.reduce((t, h) => t + h.monthly, 0),
      customers: customers.length, paying: paying.length, trials: trials.length, ended: ended.length,
      noCard: customers.filter((h) => h.plan_status.startsWith("incomplete") && h.plan_status !== "incomplete_expired").length,
      listingsAll: customers.reduce((t, h) => t + h.listings, 0),
      listingsPaying: paying.reduce((t, h) => t + h.billed, 0),
      arpa: paying.length ? mrr / paying.length : 0,
      conversion: decided ? paying.length / decided : null,
      newLast30: customers.filter((h) => Date.now() - new Date(h.created_at).getTime() < 30 * DAY).length,
      yearly: paying.filter((h) => h.billing_interval === "year").length,
    },
    tools: {
      maintenance: { hosts: customers.filter((h) => h.usage.reports30 > 0).length, reports30: sum("reports30"), aiSolved30: sum("aiSolved30"), fixed30: sum("fixed30") },
      cleaning: { hosts: customers.filter((h) => h.usage.cleansDone30 > 0 || h.usage.cleansUpcoming > 0).length, done30: sum("cleansDone30"), upcoming: sum("cleansUpcoming") },
      channels: { hosts: customers.filter((h) => h.usage.calendars > 0 || h.usage.upcomingBookings > 0).length, calendars: sum("calendars"), bookings30: sum("bookings30"), upcoming: sum("upcomingBookings") },
      own: ownUsage ?? null,
    },
    signups, byPlan, money, moneyError, hosts, demos: demosRows, waitlist, calendly, repull,
  };
}
