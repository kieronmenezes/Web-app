import { channelDb } from "./channels";
import { pdb as db } from "./property-profile-server";

/**
 * Keeps the cheaper duplicate and room prices honest.
 *
 * Duplicate listings (several listings of ONE home, grouped in Best Bookings) are checked automatically:
 *  1. One home can only host one booking at a time. If guests have actually stayed at two of the listings on the
 *     same nights, they're separate homes. Future clashes don't count: Best Bookings exists to cancel those.
 *  2. Every listing with a postcode must have the same one.
 *  3. Every listing with a map position (from Airbnb and the rest, through Repull) must be within MAX_APART_M of the others.
 *  4. Listings that give a bedroom count must give the same one.
 * Rooms (listings in the same building) are checked on postcode and map position (rooms are meant to be occupied
 * together, so double occupancy isn't evidence), and none of them may be listed as an entire home.
 * Every listing in a group or building needs a postcode or a map position, or there's nothing to check it against.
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

type Listing = { id: string; name: string; address: string; city: string; pc: string | null; lat: number | null; lng: number | null; type: string | null; bedrooms: number | null };

/** Furthest apart two listings of one home (or one building) may be on the map. Allows for rough pins. */
export const MAX_APART_M = 150;
const postcode = (l: Listing) => postcodeOf(l.pc ?? "") ?? postcodeOf(`${l.address} ${l.city}`);
const located = (l: Listing) => !!postcode(l) || (l.lat !== null && l.lng !== null);

/** Metres between two map positions. */
export function metresApart(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = (d: number) => (d * Math.PI) / 180, R = 6371000;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Address check: every listing needs a postcode or a map position. */
function unlocatedProblem(listings: Listing[], what: string): string | null {
  const missing = listings.filter((l) => !located(l)).map((l) => l.name);
  return missing.length ? `${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""} ${missing.length === 1 ? "has" : "have"} no postcode or map position, so we can't check they're ${what}. Add the postcode on the listing's settings.` : null;
}

/** Map check: two listings further apart than one building could be. */
function distanceProblem(listings: Listing[], what: string): string | null {
  const pinned = listings.filter((l): l is Listing & { lat: number; lng: number } => l.lat !== null && l.lng !== null);
  let worst: { d: number; a: string; b: string } | null = null;
  for (let i = 0; i < pinned.length; i++) for (let j = i + 1; j < pinned.length; j++) {
    const d = metresApart(pinned[i], pinned[j]);
    if (d > MAX_APART_M && (!worst || d > worst.d)) worst = { d, a: pinned[i].name, b: pinned[j].name };
  }
  if (!worst) return null;
  const far = worst.d >= 1000 ? `${(worst.d / 1000).toFixed(1)} km` : `${Math.round(worst.d)} m`;
  return `On the map, ${worst.a} and ${worst.b} are ${far} apart, so they aren't ${what}.`;
}

/** Listing-type check for duplicates: one home has one bedroom count. */
function bedroomProblem(listings: Listing[]): string | null {
  const counts = [...new Set(listings.map((l) => l.bedrooms).filter((n): n is number => typeof n === "number" && n > 0))];
  return counts.length > 1 ? `These listings have different numbers of bedrooms (${counts.sort((a, b) => a - b).join(", ")}), so they look like different homes.` : null;
}

/** Listing-type check for rooms: a room let on its own isn't an entire home. */
function wholeHomeProblem(listings: Listing[]): string | null {
  const whole = listings.filter((l) => l.type === "Entire home").map((l) => l.name);
  return whole.length ? `${whole.slice(0, 3).join(", ")} ${whole.length === 1 ? "is" : "are"} listed as an entire home on the booking site, not a room, so ${whole.length === 1 ? "it's" : "they're"} billed as ${whole.length === 1 ? "a home" : "homes"}.` : null;
}

/** Postcode check: different postcodes on listings that are meant to be one home (or one building). */
function postcodeProblem(listings: Listing[], what: string): string | null {
  const codes = [...new Set(listings.map(postcode).filter((x): x is string => !!x))];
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
    select p.id::text, p.name, p.address, p.city, p.home_group::text, p.kind, p.building,
      nullif(pp.data->'location'->>'postcode', '') as pc,
      case when coalesce(pp.data->'repull'->>'lat', pp.data->'pin'->>'lat') ~ '^-?[0-9.]+$' then coalesce(pp.data->'repull'->>'lat', pp.data->'pin'->>'lat')::float8 end as lat,
      case when coalesce(pp.data->'repull'->>'lng', pp.data->'pin'->>'lng') ~ '^-?[0-9.]+$' then coalesce(pp.data->'repull'->>'lng', pp.data->'pin'->>'lng')::float8 end as lng,
      nullif(pp.data->'essentials'->>'type', '') as type,
      case when pp.data->'essentials'->>'bedrooms' ~ '^[0-9]+$' then (pp.data->'essentials'->>'bedrooms')::int end as bedrooms
    from properties p left join property_profiles pp on pp.property_id = p.id where p.account_id = ${accountId} and p.active`;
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
      : unlocatedProblem(listings, "the same home") ?? postcodeProblem(listings, "the same home") ?? distanceProblem(listings, "the same home") ?? bedroomProblem(listings);
    results.push({ kind: "home", key, flag });
  }
  for (const [key, listings] of buildings) if (listings.length > 1) results.push({ kind: "building", key,
    flag: unlocatedProblem(listings, "rooms in one building") ?? postcodeProblem(listings, "rooms in one building") ?? distanceProblem(listings, "rooms in one building") ?? wholeHomeProblem(listings) });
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

/** Names of the listings (by id) with neither a postcode nor a map position. */
export async function unlocated(ids: string[]) {
  const s = await db();
  const rows = await s<Listing[]>`select p.id::text, p.name, p.address, p.city, nullif(pp.data->'location'->>'postcode', '') as pc,
      case when coalesce(pp.data->'repull'->>'lat', pp.data->'pin'->>'lat') ~ '^-?[0-9.]+$' then coalesce(pp.data->'repull'->>'lat', pp.data->'pin'->>'lat')::float8 end as lat,
      case when coalesce(pp.data->'repull'->>'lng', pp.data->'pin'->>'lng') ~ '^-?[0-9.]+$' then coalesce(pp.data->'repull'->>'lng', pp.data->'pin'->>'lng')::float8 end as lng, null as type, null::int as bedrooms
    from properties p left join property_profiles pp on pp.property_id = p.id where p.id::text = any(${ids})`;
  return rows.filter((l) => !located(l)).map((l) => l.name);
}

/** Whether a review means the cheaper price is withheld. */
export const blocked = (r: { flag: string | null; decision: string } | undefined) => !!r && (r.decision === "rejected" || (r.decision === "auto" && !!r.flag));

/** The state of one host's duplicate homes and room buildings, for their own pages. */
export async function reviewsFor(accountId: string) {
  const s = await db();
  return s<{ kind: ReviewKind; key: string; flag: string | null; decision: Decision }[]>`select kind, key, flag, decision from listing_reviews where account_id = ${accountId}`;
}

export type ReviewRow = { account_id: string; account: string; kind: ReviewKind; key: string; name: string; listings: string[]; flag: string | null; decision: Decision;
  flagged_at: Date | null; checked_at: Date; created_at: Date; decided_at: Date | null; backbilled_until: Date | null; backbilled_pence: number; backbilled_at: Date | null;
  plan_tier: string | null; price_pence: number | null; billing_interval: string; plan_status: string; stripe_customer_id: string | null };

/** Every host's duplicate homes and room buildings, problems first, for TrustiHost's review list. */
export async function allReviews() {
  const s = await db();
  return s<ReviewRow[]>`
    select r.account_id::text, a.name as account, r.kind, r.key, r.flag, r.decision, r.flagged_at, r.checked_at,
      r.created_at, r.decided_at, r.backbilled_until, r.backbilled_pence, r.backbilled_at,
      a.plan_tier, a.price_pence, a.billing_interval, a.plan_status, a.stripe_customer_id,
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
