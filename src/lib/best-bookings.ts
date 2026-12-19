import { db } from "./db";
import { bad, str } from "./http";
import { accountProperties, channelDb } from "./channels";
import { blocked, reviewsFor, unlocated } from "./listing-review";

/**
 * Best bookings: one real home is often listed several times (duplicate Airbnb listings), so bookings on the copies
 * can overlap. For each home this picks the set of stays that don't overlap and earn the most, and marks the rest
 * to pass on to other hosts through Host Connect.
 */

const SCHEMA = `
create table if not exists home_groups (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  name text not null,
  changeover numeric(10,2) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists home_groups_account_idx on home_groups(account_id);
alter table properties add column if not exists home_group uuid;
`;
let ready: Promise<unknown> | null = null;
async function gdb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

// Booking-site amounts typed in by the host live here (shared with landlord statements).
const MONEY_SCHEMA = `create table if not exists booking_money (booking_id uuid primary key, total numeric(12,2), guest_name text, updated_at timestamptz not null default now());
alter table booking_money add column if not exists payout numeric(12,2);`;

export type Decision = "keep" | "pass" | "fixed";
export type PlanStay = {
  id: string; listing_id: string; listing: string; channel: string; guest: string; guests: number | null;
  check_in: string; check_out: string; nights: number; amount: number | null; estimated: boolean; guide: number | null; value: number;
  /** What the booking site actually paid the host, when they've typed it in (Finance). */
  payout: number | null;
  decision: Decision; why: string; editable: boolean;
};
export type PlanBlock = { id: string; listing_id: string; check_in: string; check_out: string; note: string };
export type Plan = {
  id: string; name: string; changeover: number; city: string;
  listings: { id: string; name: string }[];
  stays: PlanStay[]; blocks: PlanBlock[];
  keep: { count: number; total: number; nights: number }; pass: { count: number; total: number };
  gain: number; clashes: number;
  /** Same-home checks: when billed as separate homes, why. */
  review: { flag: string | null; decision: "auto" | "approved" | "rejected"; separate: boolean } | null;
};

const nightsOf = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const overlaps = (a: { check_in: string; check_out: string }, b: { check_in: string; check_out: string }) => a.check_in < b.check_out && b.check_in < a.check_out;
const NOT_A_GUEST = /^(reserved|not available|blocked|airbnb \(not available\))$/i;

/**
 * Weighted interval scheduling: the set of non-overlapping stays with the biggest total value.
 * A guest can check in on the day the last one checks out. Ties go to fewer, longer stays, then earlier bookings.
 */
export function bestSet<T extends { id: string; check_in: string; check_out: string; value: number; nights: number }>(items: T[]): Set<string> {
  const xs = [...items].sort((a, b) => a.check_out.localeCompare(b.check_out) || a.check_in.localeCompare(b.check_in) || a.id.localeCompare(b.id));
  const n = xs.length;
  // p[i]: how many stays (from the start) end on or before stay i starts.
  const p = xs.map((x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m].check_out <= x.check_in) lo = m + 1; else hi = m; } return lo; });
  const best: { v: number; nights: number; k: number }[] = [{ v: 0, nights: 0, k: 0 }];
  const better = (a: { v: number; nights: number; k: number }, b: { v: number; nights: number; k: number }) =>
    a.v > b.v + 0.004 || (Math.abs(a.v - b.v) <= 0.004 && (a.nights > b.nights || (a.nights === b.nights && a.k < b.k)));
  const took: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const prev = best[Math.min(p[i], i)];
    const withIt = { v: prev.v + xs[i].value, nights: prev.nights + xs[i].nights, k: prev.k + 1 };
    const without = best[i];
    took[i] = better(withIt, without);
    best.push(took[i] ? withIt : without);
  }
  const keep = new Set<string>();
  for (let i = n - 1; i >= 0;) { if (took[i]) { keep.add(xs[i].id); i = Math.min(p[i], i) - 1; } else i--; }
  return keep;
}

type Row = { id: string; property_id: string; channel: string; source: string; check_in: string; check_out: string; kind: string; guest_name: string | null; guests: number | null;
  total: string | null; m_total: string | null; m_guest: string | null; m_payout: string | null; note: string | null; created_at: string };

/** `from` (YYYY-MM-DD) also brings in finished stays since then, for Finance. Finished stays that overlapped
 * on duplicate listings are counted once: the one that earned the most. */
export async function plans(accountId: string, opts: { from?: string; withOff?: boolean } = {}) {
  const s = await gdb();
  // Listings switched off or removed in Repull are left out of Best Bookings (Finance keeps them, with withOff, so past money still adds up).
  const props = await s<{ id: string; name: string; city: string; home_group: string | null; active: boolean }[]>`
    select id::text, name, city, home_group::text, active from properties where account_id = ${accountId} and (${!!opts.withOff} or not repull_off) order by name`;
  const groups = await s<{ id: string; name: string; changeover: string }[]>`select id::text, name, changeover from home_groups where account_id = ${accountId} order by name`;
  const today = ukToday();
  const t = await channelDb(accountId);
  await t.unsafe(MONEY_SCHEMA);
  const grouped = props.filter((p) => p.home_group && groups.some((g) => g.id === p.home_group));
  const rows = grouped.length ? await t<Row[]>`
    select b.id::text, b.property_id::text, b.channel, b.source, to_char(b.check_in, 'YYYY-MM-DD') as check_in, to_char(b.check_out, 'YYYY-MM-DD') as check_out, b.kind,
      b.guest_name, b.guests, b.total, m.total as m_total, m.guest_name as m_guest, m.payout as m_payout, b.note, b.created_at::text as created_at
    from bookings b left join booking_money m on m.booking_id = b.id
    where b.property_id::text = any(${grouped.map((p) => p.id)}) and b.check_out > ${opts.from && opts.from < today ? opts.from : today}::date and b.check_in < (${today}::date + 548)
    order by b.check_in` : [];

  // A guide price for stays whose booking site doesn't say what they paid: the average nightly rate of the stays that do.
  const known = rows.filter((r) => r.kind === "booking" && (r.m_total ?? r.total) !== null);
  const knownNights = known.reduce((a, r) => a + nightsOf(r.check_in, r.check_out), 0);
  const accountRate = knownNights ? known.reduce((a, r) => a + Number(r.m_total ?? r.total), 0) / knownNights : 0;

  const reviews = new Map((await reviewsFor(accountId)).filter((r) => r.kind === "home").map((r) => [r.key, r]));
  const out: Plan[] = groups.map((g) => {
    const listings = props.filter((p) => p.home_group === g.id);
    const ids = new Set(listings.map((l) => l.id));
    const name = new Map(listings.map((l) => [l.id, l.name]));
    const mine = rows.filter((r) => ids.has(r.property_id));
    const changeover = Number(g.changeover) || 0;
    // Dates the host blocked in TrustiHost (owner stay, repairs) can't be sold at all.
    const blocks: PlanBlock[] = mine.filter((r) => r.kind === "blocked" && r.source === "manual")
      .map((r) => ({ id: r.id, listing_id: r.property_id, check_in: r.check_in, check_out: r.check_out, note: r.note ?? "Blocked" }));
    const bookings = mine.filter((r) => r.kind === "booking");
    const gKnown = bookings.filter((r) => (r.m_total ?? r.total) !== null);
    const gNights = gKnown.reduce((a, r) => a + nightsOf(r.check_in, r.check_out), 0);
    const rate = gNights ? gKnown.reduce((a, r) => a + Number(r.m_total ?? r.total), 0) / gNights : accountRate;
    const madeAt = new Map(bookings.map((r) => [r.id, r.created_at]));
    const stays: PlanStay[] = bookings.map((r) => {
      const nights = nightsOf(r.check_in, r.check_out);
      const raw = r.m_total ?? r.total;
      const amount = raw === null ? null : Number(raw);
      const est = amount === null ? (rate ? Math.round(rate * nights) : null) : amount;
      const guest = r.m_guest || (r.guest_name && !NOT_A_GUEST.test(r.guest_name) ? r.guest_name : "") || "Guest";
      return {
        id: r.id, listing_id: r.property_id, listing: name.get(r.property_id) ?? "", channel: r.channel, guest, guests: r.guests,
        check_in: r.check_in, check_out: r.check_out, nights, amount, payout: r.m_payout === null ? null : Number(r.m_payout), estimated: amount === null, guide: amount === null ? est : null,
        // With no price at all, prefer more nights.
        value: est === null ? nights : est - changeover,
        decision: "keep", why: "", editable: r.source !== "manual" || amount === null,
      };
    });
    // Guests already staying, and stays that clash with blocked dates, are settled before choosing.
    const started = stays.filter((x) => x.check_in <= today);
    // Two stays that have both "started" can't both be in the home. The guest who arrived first is the one in the property;
    // a later arrival that clashes with them can't be kept, however much it pays (often a double booking, or the same guest twice).
    const inHome: PlanStay[] = [];
    for (const x of [...started].sort((m, n) => m.check_in.localeCompare(n.check_in) || n.value - m.value)) {
      const st = inHome.find((y) => overlaps(y, x));
      if (!st) { inHome.push(x); x.decision = "fixed"; x.why = "Guest already staying"; continue; }
      x.decision = "pass";
      x.why = st.guest === x.guest ? `Booked twice: ${x.guest} is already in on ${st.listing}` : `Can't keep: ${st.guest} is already staying until ${fmt(st.check_out)}`;
    }
    for (const x of stays) {
      if (x.check_in <= today) continue;
      // A block only stops stays on the listing it's on (block every listing to close the whole home).
      const blk = blocks.find((b) => b.listing_id === x.listing_id && overlaps(b, x));
      if (blk) { x.decision = "pass"; x.why = `Clashes with blocked dates (${blk.note})`; continue; }
      const st = inHome.find((y) => overlaps(y, x));
      if (st) { x.decision = "pass"; x.why = `Clashes with ${st.guest}, who is already staying`; }
    }
    const open = stays.filter((x) => x.decision === "keep");
    const keep = bestSet(open);
    for (const x of open) {
      if (keep.has(x.id)) continue;
      x.decision = "pass";
      const winners = open.filter((y) => keep.has(y.id) && overlaps(x, y));
      x.why = winners.length ? `Overlaps ${winners.map((w) => `${w.guest} (${w.nights} night${w.nights === 1 ? "" : "s"})`).join(" and ")}, which earn${winners.length === 1 ? "s" : ""} more` : "Earns less than the stays around it";
    }
    for (const x of open) if (keep.has(x.id) && open.some((y) => y !== x && overlaps(x, y))) x.why = "Earns the most for these dates";
    if (opts.from) {
      const done = stays.filter((x) => x.check_out <= today && x.decision === "fixed");
      const best = bestSet(done);
      for (const x of done) if (!best.has(x.id)) { x.decision = "pass"; x.why = "Overlapped a stay that earned more"; }
      for (const x of done) if (best.has(x.id)) x.why = "Stayed";
    }
    // For comparison: keeping whichever booking came in first.
    let firstCome = 0; const taken: PlanStay[] = [];
    for (const x of [...open].sort((a, b) => (madeAt.get(a.id) ?? "").localeCompare(madeAt.get(b.id) ?? "") || a.check_in.localeCompare(b.check_in))) if (!taken.some((y) => overlaps(x, y))) { taken.push(x); firstCome += x.value; }
    const kept = stays.filter((x) => x.decision !== "pass"), passed = stays.filter((x) => x.decision === "pass");
    const worth = (x: PlanStay) => x.amount ?? x.guide ?? 0;
    return {
      id: g.id, name: g.name, changeover, city: listings.find((l) => l.city)?.city ?? "", listings: listings.map((l) => ({ id: l.id, name: l.name })),
      stays: stays.sort((a, b) => a.check_in.localeCompare(b.check_in)), blocks,
      keep: { count: kept.length, total: Math.round(kept.reduce((a, x) => a + worth(x), 0)), nights: kept.reduce((a, x) => a + x.nights, 0) },
      pass: { count: passed.length, total: Math.round(passed.reduce((a, x) => a + worth(x), 0)) },
      review: (() => { const r = reviews.get(g.id); return r ? { flag: r.flag, decision: r.decision, separate: blocked(r) } : null; })(),
      gain: Math.max(0, Math.round(open.filter((x) => keep.has(x.id)).reduce((a, x) => a + x.value, 0) - firstCome)), clashes: open.filter((x) => open.some((y) => y !== x && overlaps(x, y))).length,
    };
  });
  // Listings not in a home yet, with a hint when they already have overlapping bookings (likely the same home).
  const loose = props.filter((p) => !grouped.includes(p));
  return { plans: out, loose: loose.map((p) => ({ id: p.id, name: p.name, city: p.city, active: p.active })) };
}

async function ownedListings(accountId: string, raw: unknown) {
  const ids = (Array.isArray(raw) ? raw : []).map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const mine = new Set((await accountProperties(accountId)).map((p) => p.id));
  const ok = [...new Set(ids)].filter((x) => mine.has(x));
  if (ok.length < 1) bad("Choose at least one listing.");
  return ok;
}
function changeoverOf(v: unknown) {
  if (v === undefined || v === null || String(v).trim() === "") return 0;
  const n = Number(String(v).replace(/[£$€,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 10000) bad("Enter the cost of each changeover as a number, like 60.");
  return Math.round(n * 100) / 100;
}

/** Grouping listings makes the extra ones cheaper, so the host confirms they're really one home, and each has an address we can check. */
async function mustConfirm(ids: string[], b: Record<string, unknown>) {
  if (ids.length > 1 && b.confirmSame !== true) bad("Tick the box to confirm these listings are the same home.");
  if (ids.length > 1) {
    const missing = await unlocated(ids);
    if (missing.length) bad(`Add a postcode to ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""} first (Listings → the listing → Location). We check duplicate listings are at the same address.`);
  }
}

export async function createGroup(accountId: string, b: Record<string, unknown>) {
  const s = await gdb();
  const name = str(b.name, 80, "Home name");
  const ids = await ownedListings(accountId, b.listingIds);
  await mustConfirm(ids, b);
  const [g] = await s<{ id: string }[]>`insert into home_groups (account_id, name, changeover) values (${accountId}, ${name}, ${changeoverOf(b.changeover)}) returning id::text`;
  await s`update properties set home_group = ${g.id} where account_id = ${accountId} and id::text = any(${ids})`;
  return g.id;
}

export async function updateGroup(accountId: string, id: string, b: Record<string, unknown>) {
  const s = await gdb();
  const [g] = await s`select 1 from home_groups where id::text = ${id} and account_id = ${accountId}`;
  if (!g) bad("Home not found.", 404);
  if (b.name !== undefined) await s`update home_groups set name = ${str(b.name, 80, "Home name")} where id::text = ${id}`;
  if (b.changeover !== undefined) await s`update home_groups set changeover = ${changeoverOf(b.changeover)} where id::text = ${id}`;
  if (b.listingIds !== undefined) {
    const ids = await ownedListings(accountId, b.listingIds);
    await mustConfirm(ids, b);
    await s`update properties set home_group = null where account_id = ${accountId} and home_group::text = ${id} and not (id::text = any(${ids}))`;
    await s`update properties set home_group = ${id} where account_id = ${accountId} and id::text = any(${ids})`;
  }
}

export async function deleteGroup(accountId: string, id: string) {
  const s = await gdb();
  const [g] = await s`delete from home_groups where id::text = ${id} and account_id = ${accountId} returning id`;
  if (!g) bad("Home not found.", 404);
  await s`update properties set home_group = null where account_id = ${accountId} and home_group::text = ${id}`;
}

/** Stays Best Bookings passes on to other hosts: they never get a clean at this home. */
export async function passedStayIds(accountId: string): Promise<Set<string>> {
  const { plans: list } = await plans(accountId);
  return new Set(list.flatMap((g) => g.stays.filter((x) => x.decision === "pass").map((x) => x.id)));
}

/* ---------- keeping the duplicate listings' calendars in step ---------- */

const addDay = (d: string, n = 1) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/**
 * Nights to close on each listing because another listing of the same home is taken: a stay Best Bookings keeps
 * (or a guest already staying). Blocks stay on the listing they were added to. Stays it passes on don't close anything, so those
 * dates stay open for a better booking. Homes TrustiHost found to be separate homes are left alone.
 */
export function homeClosures(list: Plan[]) {
  const today = ukToday();
  const close = new Map<string, Set<string>>();
  for (const g of list) {
    if (g.review?.decision === "rejected" || g.listings.length < 2) continue;
    // Blocks stay on the listing they were added to; each listing's own blocks are sent with its calendar.
    const taken = g.stays.filter((x) => x.decision !== "pass");
    for (const l of g.listings) {
      const set = close.get(l.id) ?? new Set<string>();
      for (const x of taken) {
        if (x.listing_id === l.id) continue; // its own booking site already has it
        for (let d = x.check_in < today ? today : x.check_in; d < x.check_out; d = addDay(d)) set.add(d);
      }
      close.set(l.id, set);
    }
  }
  return close;
}

const STATE_SCHEMA = `
create table if not exists bb_state (
  booking_id uuid primary key,
  account_id uuid not null,
  group_id uuid not null,
  decision text not null,
  guest text, listing text,
  check_in date, check_out date
);
create index if not exists bb_state_account_idx on bb_state(account_id);`;
let stateReady: Promise<unknown> | null = null;
const fmt = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * After each sync: when a stay Best Bookings was keeping has gone (cancelled), tell the host what happens next.
 * If a passed-on booking for those dates is still there it's now kept instead (the replacement), and its dates
 * close on the other listings. If nothing was waiting, the dates open again on every listing for that home.
 */
export async function watchCancellations(accountId: string, list: Plan[], autoClose: boolean) {
  const s = await gdb();
  stateReady ??= s.unsafe(STATE_SCHEMA).catch((e) => { stateReady = null; throw e; });
  await stateReady;
  const today = ukToday();
  const before = await s<{ booking_id: string; group_id: string; decision: string; guest: string | null; listing: string | null; check_in: string; check_out: string }[]>`
    select booking_id::text, group_id::text, decision, guest, listing, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out
    from bb_state where account_id = ${accountId}`;
  const prev = new Map(before.map((r) => [r.booking_id, r]));
  const notes: { title: string; body: string; dedupe: string }[] = [];
  if (before.length) {
    const now = new Map(list.flatMap((g) => g.stays.map((x) => [x.id, { g, x }] as const)));
    for (const r of before) {
      if (r.decision !== "keep" || now.has(r.booking_id) || r.check_in <= today) continue;
      const g = list.find((x) => x.id === r.group_id);
      if (!g) continue;
      const gone = { check_in: r.check_in, check_out: r.check_out };
      // Bookings that were being passed on for these dates and are now kept: the replacements.
      const subs = g.stays.filter((x) => x.decision === "keep" && prev.get(x.id)?.decision === "pass" && overlaps(x, gone));
      const when = `${fmt(r.check_in)} – ${fmt(r.check_out)}`;
      if (subs.length) {
        notes.push({ dedupe: `bb:cancel:${r.booking_id}`, title: `Cancelled at ${g.name}: replacement kept`,
          body: `${r.guest || "A guest"} cancelled (${when}). ${subs.map((x) => `${x.guest} on ${x.listing} (${fmt(x.check_in)} – ${fmt(x.check_out)})`).join(" and ")} ${subs.length === 1 ? "was" : "were"} being passed on and ${subs.length === 1 ? "is" : "are"} now kept instead, so don't pass ${subs.length === 1 ? "it" : "them"} on.${autoClose ? " Those dates are closed on your other listings for this home." : ""}` });
      } else {
        notes.push({ dedupe: `bb:cancel:${r.booking_id}`, title: `Cancelled at ${g.name}: dates open again`,
          body: `${r.guest || "A guest"} cancelled (${when}) and no other booking was waiting for those dates. ${autoClose ? `They're open again on all ${g.listings.length} listings for this home, so the first good booking can fill them.` : "Open them on your other listings for this home so they can be booked."}` });
      }
    }
  }
  // Remember today's decisions for next time.
  const rows = list.flatMap((g) => g.stays.filter((x) => x.check_out > today).map((x) => ({
    booking_id: x.id, account_id: accountId, group_id: g.id, decision: x.decision, guest: x.guest, listing: x.listing, check_in: x.check_in, check_out: x.check_out })));
  await s.begin(async (q) => {
    await q`delete from bb_state where account_id = ${accountId}`;
    for (let i = 0; i < rows.length; i += 500) await q`insert into bb_state ${q(rows.slice(i, i + 500))}`;
  });
  if (notes.length) {
    const { hostsOf, send } = await import("./notifications");
    const to = await hostsOf(accountId);
    for (const n of notes.slice(0, 20)) await send(accountId, to, { kind: "channel_booking", url: "/best-bookings", ...n }).catch(() => undefined);
  }
  return notes.length;
}
