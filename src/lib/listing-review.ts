import { db } from "./db";
import { channelDb } from "./channels";

/**
 * Keeps the cheaper duplicate and room prices honest.
 *
 * Duplicate listings (several listings of ONE home, grouped in Best Bookings) are checked automatically:
 *  1. One home can only host one booking at a time. If guests have actually stayed at two of the listings on the
 *     same nights, they're separate homes. Future clashes don't count: Best Bookings exists to cancel those.
 *  2. Every listing with a postcode must have the same one.
 * Rooms (listings in the same building) are checked on postcode only, since rooms are meant to be occupied together.
 * A failed check bills those listings as separate homes until TrustiHost reviews it. TrustiHost can approve
 * (keep the cheaper price) or reject (always full price) from the Owner Portal.
 */

export type ReviewKind = "home" | "building";
export type Decision = "auto" | "approved" | "rejected";
/** Nights of guests staying at two listings at once before a home counts as two. One is allowed for a same-day mix-up. */
export const SHARED_NIGHTS_LIMIT = 2;
const LOOKBACK_DAYS = 180;
const STALE_MS = 6 * 3600_000;
const NOT_A_GUEST = /^(reserved|not available|blocked|airbnb \(not available\))$/i;

/** A UK postcode in an address, normalised ("sw1a1aa" → "SW1A 1AA"), or null. */
export function postcodeOf(text: string): string | null {
  const m = text.toUpperCase().match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/);
  return m ? `${m[1]} ${m[2]}` : null;
}

const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

type Listing = { id: string; name: string; address: string; city: string };

/** Postcode check: different postcodes on listings that are meant to be one home (or one building). */
function postcodeProblem(listings: Listing[], what: string): string | null {
  const codes = [...new Set(listings.map((l) => postcodeOf(`${l.address} ${l.city}`)).filter((x): x is string => !!x))];
  return codes.length > 1 ? `These listings have different postcodes (${codes.slice(0, 3).join(", ")}), so they aren't ${what}.` : null;
}

/** Double-occupancy check: past nights when guests were staying at two or more of the listings at the same time. */
function sharedNights(listings: Listing[], stays: { property_id: string; check_in: string; check_out: string }[], today: string) {
  const ids = new Set(listings.map((l) => l.id));
  const byNight = new Map<string, Set<string>>();
  for (const b of stays) {
    if (!ids.has(b.property_id)) continue;
    for (let d = b.check_in; d < b.check_out && d < today; d = addDays(d, 1)) {
      if (!byNight.has(d)) byNight.set(d, new Set());
      byNight.get(d)!.add(b.property_id);
    }
  }
  return [...byNight].filter(([, who]) => who.size > 1).map(([d]) => d).sort();
}

const fmt = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Runs the checks for one host and saves the results. `force` runs even if checked in the last few hours. */
export async function checkListings(accountId: string, force = false) {
  const s = await db();
  if (!force) {
    const [a] = await s<{ at: Date | null }[]>`select listings_checked_at as at from accounts where id = ${accountId}`;
    if (a?.at && Date.now() - a.at.getTime() < STALE_MS) return;
  }
  const props = await s<(Listing & { home_group: string | null; kind: string; building: string })[]>`
    select id::text, name, address, city, home_group::text, kind, building from properties where account_id = ${accountId} and active`;
  const groups = new Map<string, Listing[]>(), buildings = new Map<string, Listing[]>();
  for (const p of props) {
    if (p.home_group) (groups.get(p.home_group) ?? groups.set(p.home_group, []).get(p.home_group)!).push(p);
    else if (p.building.trim()) { const k = p.building.trim().toLowerCase(); (buildings.get(k) ?? buildings.set(k, []).get(k)!).push(p); }
  }
  const multi = [...groups].filter(([, l]) => l.length > 1);
  const today = ukToday();
  let stays: { property_id: string; check_in: string; check_out: string; guest_name: string | null }[] = [];
  if (multi.length) {
    try {
      const t = await channelDb(accountId);
      stays = await t<typeof stays>`select property_id::text, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, guest_name
        from bookings where kind = 'booking' and property_id::text = any(${multi.flatMap(([, l]) => l.map((x) => x.id))})
          and check_in < ${today}::date and check_out > ${addDays(today, -LOOKBACK_DAYS)}::date`;
      stays = stays.filter((b) => !b.guest_name || !NOT_A_GUEST.test(b.guest_name.trim()));
    } catch (e) { console.error("listing check: couldn't read bookings for", accountId, e); }
  }
  const results: { kind: ReviewKind; key: string; flag: string | null }[] = [];
  for (const [key, listings] of multi) {
    const nights = sharedNights(listings, stays, today);
    const flag = nights.length >= SHARED_NIGHTS_LIMIT
      ? `Guests stayed at two of these listings at the same time on ${nights.length} night${nights.length === 1 ? "" : "s"} (first ${fmt(nights[0])}, last ${fmt(nights[nights.length - 1])}). One home can only host one booking at a time, so these are separate homes.`
      : postcodeProblem(listings, "the same home");
    results.push({ kind: "home", key, flag });
  }
  for (const [key, listings] of buildings) if (listings.length > 1) results.push({ kind: "building", key, flag: postcodeProblem(listings, "rooms in one building") });
  for (const r of results) {
    // New evidence after an approval sends it back to the automatic rule; a rejection stays until TrustiHost changes it.
    await s`insert into listing_reviews (account_id, kind, key, flag, flagged_at, checked_at) values (${accountId}, ${r.kind}, ${r.key}, ${r.flag}, ${r.flag ? new Date() : null}, now())
      on conflict (account_id, kind, key) do update set
        decision = case when excluded.flag is not null and listing_reviews.flag is distinct from excluded.flag and listing_reviews.decision = 'approved' then 'auto' else listing_reviews.decision end,
        flagged_at = case when excluded.flag is null then null when listing_reviews.flag is distinct from excluded.flag then now() else listing_reviews.flagged_at end,
        flag = excluded.flag, checked_at = now()`;
  }
  // Forget reviews for homes and buildings that no longer exist (an owner ruling on a deleted group is meaningless).
  const live = results.map((r) => `${r.kind}:${r.key}`);
  await s`delete from listing_reviews where account_id = ${accountId} and not ((kind || ':' || key) = any(${live}))`;
  await s`update accounts set listings_checked_at = now() where id = ${accountId}`;
}

/** Whether a review means the cheaper price is withheld. */
export const blocked = (r: { flag: string | null; decision: string } | undefined) => !!r && (r.decision === "rejected" || (r.decision === "auto" && !!r.flag));

/** The state of one host's duplicate homes and room buildings, for their own pages. */
export async function reviewsFor(accountId: string) {
  const s = await db();
  return s<{ kind: ReviewKind; key: string; flag: string | null; decision: Decision }[]>`select kind, key, flag, decision from listing_reviews where account_id = ${accountId}`;
}

/** Every host's duplicate homes and room buildings, problems first, for TrustiHost's review list. */
export async function allReviews() {
  const s = await db();
  return s<{ account_id: string; account: string; kind: ReviewKind; key: string; name: string; listings: string[]; flag: string | null; decision: Decision; flagged_at: Date | null; checked_at: Date }[]>`
    select r.account_id::text, a.name as account, r.kind, r.key, r.flag, r.decision, r.flagged_at, r.checked_at,
      coalesce(case when r.kind = 'home' then (select name from home_groups g where g.id::text = r.key) end,
        (select min(building) from properties p where p.account_id = r.account_id and lower(trim(p.building)) = r.key), r.key) as name,
      coalesce((select array_agg(p.name order by p.name) from properties p where p.account_id = r.account_id and p.active
        and ((r.kind = 'home' and p.home_group::text = r.key) or (r.kind = 'building' and p.home_group is null and lower(trim(p.building)) = r.key))), '{}') as listings
    from listing_reviews r join accounts a on a.id = r.account_id
    order by (r.flag is not null and r.decision = 'auto') desc, r.decision = 'rejected' desc, a.name, name`;
}

export async function decide(accountId: string, kind: ReviewKind, key: string, decision: Decision) {
  const s = await db();
  const [r] = await s`update listing_reviews set decision = ${decision}, decided_at = now() where account_id = ${accountId} and kind = ${kind} and key = ${key} returning key`;
  return !!r;
}
