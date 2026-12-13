import { db } from "./db";
import { channelDb } from "./channels";
import { rawProfile } from "./property-profile-server";

/**
 * What Dynamic Pricing knows about a listing and where it is, so a city flat, a seaside cottage and a big country house
 * are priced differently. Everything here comes from sources TrustiHost may use:
 *  - The listing's own details (type, bedrooms, sleeps, amenities, postcode) from its profile.
 *  - postcodes.io (free, open data): where the postcode is, the council area, and whether it's urban or rural.
 *  - Similar homes already on TrustiHost nearby: what they actually earned per night (anonymised, only shown when
 *    there are at least 5 homes from at least 2 hosts, so no one host's figures can be picked out).
 *  - Ticketmaster's Discovery API (free key, TICKETMASTER_API_KEY): big concerts and matches near the listing.
 */

export type AreaType = "city" | "town" | "seaside" | "countryside";
export const AREA_NAMES: Record<AreaType, string> = { city: "Big city", town: "Town", seaside: "Seaside", countryside: "Countryside" };

/** How each month compares with an average month for each kind of area (percent). */
export const SEASONS: Record<AreaType, number[]> = {
  city: [-10, -8, -3, 0, 3, 5, 8, 8, 5, 3, 0, 8],          // steadier all year, busy summer and December
  town: [-12, -8, -4, 0, 4, 8, 12, 15, 4, 0, -8, 0],
  seaside: [-30, -25, -15, 0, 5, 15, 30, 40, 10, -5, -20, -5], // summer is everything
  countryside: [-20, -15, -5, 5, 5, 10, 20, 25, 8, 5, -10, 5],
};
/** Starting percentages for each kind of area. The host can change any of them. */
export const PRESETS: Record<AreaType, { weekend_pct: number; sunday_pct: number; holiday_pct: number; school_pct: number; last_minute_pct: number }> = {
  city: { weekend_pct: 12, sunday_pct: -10, holiday_pct: 5, school_pct: 5, last_minute_pct: 15 },
  town: { weekend_pct: 12, sunday_pct: -8, holiday_pct: 10, school_pct: 8, last_minute_pct: 15 },
  seaside: { weekend_pct: 20, sunday_pct: -12, holiday_pct: 20, school_pct: 20, last_minute_pct: 12 },
  countryside: { weekend_pct: 20, sunday_pct: -10, holiday_pct: 20, school_pct: 15, last_minute_pct: 12 },
};

const SEASIDE = /cornwall|isles of scilly|isle of wight|torbay|north norfolk|blackpool|brighton and hove|bournemouth|thanet|east devon|south hams|north devon|torridge|pembrokeshire|gwynedd|anglesey|conwy|ceredigion|dorset|folkestone|rother|hastings|east lindsey|tendring|great yarmouth|east suffolk|scarborough|whitby|northumberland|highland|argyll|na h-eileanan|orkney|shetland|sefton|wyre|fylde|arun|eastbourne|worthing|weymouth|isle of anglesey|swansea|cumberland|westmorland/i;
const BIG_CITY = /^(london|manchester|birmingham|leeds|liverpool|glasgow city|city of edinburgh|bristol|newcastle upon tyne|sheffield|nottingham|cardiff|belfast|leicester)/i;

const SCHEMA = `
create table if not exists pricing_places (postcode text primary key, data jsonb not null, fetched_at timestamptz not null default now());
create table if not exists pricing_market (
  property_id uuid primary key, account_id uuid not null, lat double precision, lng double precision, district text,
  bedrooms int, sleeps int, area text, adr numeric(10,2), nights int, updated_at timestamptz not null default now()
);
`;
let ready: Promise<void> | null = null;
async function mdb() {
  const s = await db();
  if (!ready) ready = s.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

export type Place = { postcode: string; lat: number; lng: number; district: string; region: string; country: string; rural: boolean; conurbation: boolean; nationalPark: string | null; town: string | null };

/** Where a UK postcode is (cached for 90 days). Null if it isn't a real postcode or postcodes.io can't be reached. */
export async function locate(postcode: string | null | undefined): Promise<Place | null> {
  const pc = (postcode ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (pc.length < 5 || pc.length > 8) return null;
  const s = await mdb();
  const [c] = await s<{ data: Place }[]>`select data from pricing_places where postcode = ${pc} and fetched_at > now() - interval '90 days'`;
  if (c) return c.data;
  try {
    const r = await fetch(`https://api.postcodes.io/postcodes/${pc}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { result?: Record<string, unknown> };
    const x = j.result;
    if (!x || typeof x.latitude !== "number") return null;
    const ruc = `${x.ruc11 ?? ""} ${x.ruc21 ?? ""}`;
    const park = typeof x.national_park === "string" && !/non-national park/i.test(x.national_park) ? x.national_park : null;
    const place: Place = {
      postcode: String(x.postcode ?? pc), lat: x.latitude as number, lng: x.longitude as number, district: String(x.admin_district ?? ""), region: String(x.region ?? x.country ?? ""),
      country: String(x.country ?? ""), rural: /rural/i.test(ruc) && !/urban/i.test(String(x.ruc11 ?? "")), conurbation: /conurbation|large urban/i.test(ruc), nationalPark: park,
      town: typeof x.bua === "string" ? x.bua : null,
    };
    await s`insert into pricing_places (postcode, data) values (${pc}, ${s.json(place)}) on conflict (postcode) do update set data = excluded.data, fetched_at = now()`;
    return place;
  } catch { return null; }
}

/** A best guess at the kind of area, which the host can change. */
export function guessArea(p: Place | null, city: string): AreaType {
  if (!p) return BIG_CITY.test(city) ? "city" : "town";
  if (SEASIDE.test(p.district) || SEASIDE.test(p.town ?? "")) return "seaside";
  if (p.nationalPark || p.rural) return "countryside";
  if (p.conurbation || p.region === "London" || BIG_CITY.test(p.district)) return "city";
  return "town";
}

export type ListingFacts = {
  type: string | null; bedrooms: number | null; sleeps: number | null; amenities: string[]; postcode: string | null; city: string; area: string | null;
  place: Place | null; guessedArea: AreaType; profileBase: number | null; group: boolean; standout: string[];
};
const numOrNull = (v: unknown) => (typeof v === "number" && v >= 0 ? v : typeof v === "string" && v.trim() && !isNaN(Number(v)) ? Number(v) : null);

/** Everything about the listing that changes how it should be priced. */
export async function listingFacts(propertyId: string): Promise<ListingFacts> {
  const s = await db();
  const [p] = await s<{ city: string }[]>`select city from properties where id = ${propertyId}`;
  const d = await rawProfile(propertyId);
  const e = d.essentials ?? {}, loc = d.location ?? {};
  const amenities: string[] = Array.isArray(d.amenities?.list) ? d.amenities.list : [];
  const postcode = typeof loc.postcode === "string" && loc.postcode.trim() ? loc.postcode.trim() : null;
  const place = await locate(postcode);
  const bedrooms = numOrNull(e.bedrooms), sleeps = numOrNull(e.sleeps);
  return {
    type: typeof e.type === "string" ? e.type : null, bedrooms, sleeps, amenities, postcode, city: p?.city ?? "", area: typeof loc.area === "string" ? loc.area : null,
    place, guessedArea: guessArea(place, p?.city ?? ""), profileBase: numOrNull(d.base?.nightly),
    group: (sleeps ?? 0) >= 8 || (bedrooms ?? 0) >= 4,
    standout: amenities.filter((a) => /hot tub|pool|sea view|garden|ev charger|free parking/i.test(a)),
  };
}

/* ---------- similar homes on TrustiHost ---------- */

/** Records what this listing earned per night (last 12 months) for the anonymised comparison. Run daily. */
export async function recordMarket(accountId: string, propertyId: string, facts: ListingFacts, area: AreaType) {
  const s = await mdb();
  const t = await channelDb(accountId);
  const [r] = await t<{ adr: string | null; nights: number }[]>`
    select sum(total) / nullif(sum(check_out - check_in), 0) as adr, coalesce(sum(check_out - check_in), 0)::int as nights from bookings
    where property_id = ${propertyId} and kind = 'booking' and total > 0 and check_in > current_date - 365 and check_in <= current_date and (currency is null or currency = 'GBP')`;
  await s`insert into pricing_market (property_id, account_id, lat, lng, district, bedrooms, sleeps, area, adr, nights, updated_at)
    values (${propertyId}, ${accountId}, ${facts.place?.lat ?? null}, ${facts.place?.lng ?? null}, ${facts.place?.district ?? null}, ${facts.bedrooms}, ${facts.sleeps}, ${area},
      ${r?.adr ? Number(r.adr) : null}, ${r?.nights ?? 0}, now())
    on conflict (property_id) do update set lat = excluded.lat, lng = excluded.lng, district = excluded.district, bedrooms = excluded.bedrooms, sleeps = excluded.sleeps,
      area = excluded.area, adr = excluded.adr, nights = excluded.nights, updated_at = now()`;
}

export type Comps = { median: number; low: number; high: number; homes: number; radiusKm: number } | null;
/** Similar homes (same bedrooms, give or take one) on TrustiHost within 15 km: their typical nightly rate. */
export async function similarHomes(accountId: string, facts: ListingFacts): Promise<Comps> {
  if (!facts.place) return null;
  const s = await mdb();
  for (const km of [5, 15]) {
    const rows = await s<{ adr: string; account_id: string }[]>`
      select adr, account_id from pricing_market where account_id <> ${accountId} and adr is not null and nights >= 10 and lat is not null
        and (${facts.bedrooms}::int is null or bedrooms is null or abs(bedrooms - ${facts.bedrooms}::int) <= 1)
        and 6371 * 2 * asin(sqrt(power(sin(radians(lat - ${facts.place.lat}) / 2), 2) + cos(radians(${facts.place.lat})) * cos(radians(lat)) * power(sin(radians(lng - ${facts.place.lng}) / 2), 2))) <= ${km}`;
    if (rows.length >= 5 && new Set(rows.map((r) => r.account_id)).size >= 2) {
      const v = rows.map((r) => Number(r.adr)).sort((a, b) => a - b);
      const q = (f: number) => v[Math.min(v.length - 1, Math.floor(f * (v.length - 1)))];
      return { median: Math.round(q(0.5)), low: Math.round(q(0.25)), high: Math.round(q(0.75)), homes: v.length, radiusKm: km };
    }
  }
  return null;
}

/* ---------- big events nearby ---------- */

export type AutoEvent = { date: string; name: string; venue: string; pct: number };
const BIG_VENUE = /stadium|arena|\bo2\b|wembley|twickenham|murrayfield|anfield|old trafford|etihad|emirates|tottenham hotspur|hampden|ovo hydro|principality|ao arena|utilita|motorpoint|first direct|co-op live|hyde park|finsbury park|racecourse|showground|circuit|silverstone|wimbledon|lord's|the oval|edgbaston|headingley/i;
const eventsCache = new Map<string, { at: number; list: AutoEvent[] }>();

/** Concerts, matches and shows within 10 miles over the next 12 months (Ticketmaster). Empty if there's no key. */
export async function nearbyEvents(place: Place | null): Promise<AutoEvent[]> {
  const key = process.env.TICKETMASTER_API_KEY?.trim();
  if (!key || !place) return [];
  const ck = `${place.lat.toFixed(2)},${place.lng.toFixed(2)}`;
  const hit = eventsCache.get(ck);
  if (hit && Date.now() - hit.at < 12 * 3600_000) return hit.list;
  const byDay = new Map<string, { names: string[]; venue: string; big: boolean }>();
  const end = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 19) + "Z";
  try {
    for (let page = 0; page < 5; page++) {
      const u = new URL("https://app.ticketmaster.com/discovery/v2/events.json");
      u.search = new URLSearchParams({ apikey: key, latlong: `${place.lat},${place.lng}`, radius: "10", unit: "miles", size: "200", page: String(page), sort: "date,asc",
        endDateTime: end, countryCode: "GB" }).toString();
      const r = await fetch(u, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) break;
      const j = (await r.json()) as { _embedded?: { events?: { name?: string; dates?: { start?: { localDate?: string } }; _embedded?: { venues?: { name?: string }[] } }[] }; page?: { totalPages?: number } };
      for (const e of j._embedded?.events ?? []) {
        const date = e.dates?.start?.localDate, venue = e._embedded?.venues?.[0]?.name ?? "";
        if (!date || !e.name) continue;
        const d = byDay.get(date) ?? { names: [], venue, big: false };
        d.names.push(e.name); if (BIG_VENUE.test(venue)) { d.big = true; d.venue = venue; }
        byDay.set(date, d);
      }
      if (page + 1 >= (j.page?.totalPages ?? 1)) break;
    }
  } catch { /* keep whatever we have */ }
  // A big venue moves prices a lot; a busy night of smaller shows a little.
  const list: AutoEvent[] = [];
  for (const [date, d] of byDay) {
    if (d.big) list.push({ date, name: d.names[0].slice(0, 60), venue: d.venue, pct: 25 });
    else if (d.names.length >= 4) list.push({ date, name: `${d.names.length} events nearby`, venue: d.venue, pct: 8 });
  }
  eventsCache.set(ck, { at: Date.now(), list });
  return list;
}
