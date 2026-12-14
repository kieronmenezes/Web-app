import { db } from "./db";
import { HttpError } from "./errors";
import { accountProperties, channelDb } from "./channels";
import { getAccount } from "./billing";
import { repull, repullCred } from "./repull";
import { rawProfile as rawProfileOf, nightlyRates } from "./property-profile-server";
import { AREA_NAMES, PRESETS, SEASONS, listingFacts, nearbyEvents, recordMarket, similarHomes, type AreaType, type ListingFacts } from "./pricing-market";

/**
 * Dynamic Pricing: a price for every free night of the next 12 months, worked out again every day (and whenever the
 * host changes a setting or asks), from data TrustiHost is allowed to use. No booking site is scraped.
 *
 * Each night starts at the listing's base price, then these adjustments are applied one after another:
 *  - Season: the month's usual demand for this kind of area (city, town, seaside, countryside: worked out from the
 *    postcode), blended with the host's own booking history when there's enough.
 *  - Weekend: Friday and Saturday nights.
 *  - Holidays: UK bank holiday weekends (from GOV.UK), school holidays (England, approximate) and Christmas / New Year.
 *  - Events: dates the host adds themselves, plus big concerts and matches within 10 miles (Ticketmaster).
 *  - Size: big homes (sleeps 8+) earn more at weekends and holidays and less midweek.
 *  - Pace: in the next 90 days, nights around it booking faster or slower than usual for that far ahead.
 *  - Gap: one or two free nights stuck between stays, made cheaper so they fill.
 *  - Timing: a last-minute discount for nights very soon, and an optional early-bird change for nights far ahead.
 * The result is rounded and kept between the host's floor and ceiling. A night the host priced by hand keeps that price.
 * When the host switches on "Send to booking sites", changed prices go to Airbnb, Booking.com and Vrbo through Repull.
 */

export const HORIZON = 365;

const SCHEMA = `
create table if not exists pricing_settings (
  property_id uuid primary key,
  enabled boolean not null default false,
  push boolean not null default false,           -- send prices to the booking sites
  base numeric(10,2),
  floor numeric(10,2),
  ceiling numeric(10,2),
  currency text not null default 'GBP',
  region text not null default 'england-and-wales',
  weekend_pct int not null default 15,
  holiday_pct int not null default 15,
  school_pct int not null default 10,
  season_pct int not null default 100,           -- how strongly seasons count, 0-200%
  last_minute_days int not null default 7,
  last_minute_pct int not null default 15,
  far_days int not null default 120,
  far_pct int not null default 0,                -- + for higher far ahead, - for an early-bird discount
  gap_pct int not null default 20,
  pace boolean not null default true,
  events jsonb not null default '[]',            -- [{ name, from, to, pct }]
  area_type text,                                -- city | town | seaside | countryside (null: TrustiHost's guess from the postcode)
  sunday_pct int not null default -8,
  auto_events boolean not null default true,     -- big concerts and matches nearby (Ticketmaster)
  computed_at timestamptz,
  pushed_at timestamptz,
  push_error text,
  updated_at timestamptz not null default now()
);
alter table pricing_settings add column if not exists area_type text;
alter table pricing_settings add column if not exists sunday_pct int not null default -8;
alter table pricing_settings add column if not exists auto_events boolean not null default true;
alter table pricing_settings add column if not exists min_stay int;                -- the usual minimum stay (null: from the listing's details, else 2)
alter table pricing_settings add column if not exists gap_min boolean not null default true; -- shorter minimum stays to fill gaps, down to one night
create table if not exists pricing_nights (
  property_id uuid not null,
  night date not null,
  price numeric(10,2),                           -- null when the night is booked
  factors jsonb not null default '[]',           -- [{ k, label, pct }]
  manual numeric(10,2),                          -- set by the host: kept as it is
  pushed numeric(10,2),                          -- last price sent to the booking sites
  primary key (property_id, night)
);
alter table pricing_nights add column if not exists min_nights int;
alter table pricing_nights add column if not exists pushed_min int;
`;
type Sql = Awaited<ReturnType<typeof channelDb>>;
const ready = new WeakMap<object, Promise<void>>();
async function pdb(accountId: string): Promise<Sql> {
  const t = await channelDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

export type Event = { name: string; from: string; to: string; pct: number };
export type Settings = {
  property_id: string; enabled: boolean; push: boolean; base: number | null; floor: number | null; ceiling: number | null; currency: string; region: string;
  weekend_pct: number; holiday_pct: number; school_pct: number; season_pct: number; last_minute_days: number; last_minute_pct: number;
  far_days: number; far_pct: number; gap_pct: number; pace: boolean; events: Event[]; computed_at: string | null; pushed_at: string | null; push_error: string | null;
  area_type: AreaType | null; sunday_pct: number; auto_events: boolean; min_stay: number | null; gap_min: boolean;
};
const DEFAULTS: Omit<Settings, "property_id"> = {
  enabled: false, push: false, base: null, floor: null, ceiling: null, currency: "GBP", region: "england-and-wales", weekend_pct: 15, holiday_pct: 15, school_pct: 10,
  season_pct: 100, last_minute_days: 7, last_minute_pct: 15, far_days: 120, far_pct: 0, gap_pct: 20, pace: true, events: [], computed_at: null, pushed_at: null, push_error: null,
  area_type: null, sunday_pct: -8, auto_events: true, min_stay: null, gap_min: true,
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const toSettings = (r: Record<string, unknown>): Settings => ({
  ...DEFAULTS, ...(r as object), base: num(r.base), floor: num(r.floor), ceiling: num(r.ceiling),
  computed_at: r.computed_at ? new Date(r.computed_at as string).toISOString() : null, pushed_at: r.pushed_at ? new Date(r.pushed_at as string).toISOString() : null,
} as Settings);

/* ---------- dates ---------- */

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
const dow = (d: string) => new Date(d + "T00:00:00Z").getUTCDay(); // 0 Sunday … 6 Saturday
const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const daysBetween = (a: string, b: string) => Math.round((+new Date(b + "T00:00:00Z") - +new Date(a + "T00:00:00Z")) / 864e5);

function easter(y: number) { // Anonymous Gregorian algorithm
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
const nthWeekday = (y: number, m: number, wd: number, n: number) => { const d = new Date(Date.UTC(y, m - 1, 1)); while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() + 1); d.setUTCDate(d.getUTCDate() + 7 * (n - 1)); return iso(d); };
const lastWeekday = (y: number, m: number, wd: number) => { const d = new Date(Date.UTC(y, m, 0)); while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() - 1); return iso(d); };

/** Bank holidays worked out by rule: used if GOV.UK can't be reached. */
function ruleHolidays(y: number, region: string): { date: string; title: string }[] {
  const e = easter(y), out = [
    { date: `${y}-01-01`, title: "New Year's Day" }, { date: addDays(e, -2), title: "Good Friday" },
    { date: nthWeekday(y, 5, 1, 1), title: "Early May bank holiday" }, { date: lastWeekday(y, 5, 1), title: "Spring bank holiday" },
    { date: `${y}-12-25`, title: "Christmas Day" }, { date: `${y}-12-26`, title: "Boxing Day" },
  ];
  if (region === "scotland") out.push({ date: `${y}-01-02`, title: "2nd January" }, { date: nthWeekday(y, 8, 1, 1), title: "Summer bank holiday" });
  else out.push({ date: addDays(e, 1), title: "Easter Monday" }, { date: lastWeekday(y, 8, 1), title: "Summer bank holiday" });
  return out;
}
let govuk: { at: number; data: Record<string, { date: string; title: string }[]> } | null = null;
async function bankHolidays(region: string, from: string, to: string) {
  if (!govuk || Date.now() - govuk.at > 864e5) {
    try {
      const r = await fetch("https://www.gov.uk/bank-holidays.json", { signal: AbortSignal.timeout(8000) });
      const j = (await r.json()) as Record<string, { events?: { date: string; title: string }[] }>;
      govuk = { at: Date.now(), data: Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v.events ?? []])) };
    } catch { govuk = { at: Date.now() - 864e5 + 3_600_000, data: {} }; } // try again in an hour
  }
  let list = govuk.data[region] ?? [];
  const years = [...new Set([from.slice(0, 4), to.slice(0, 4)].map(Number))];
  // GOV.UK only lists about a year ahead: fill any later year by rule.
  for (const y of years) if (!list.some((h) => h.date.startsWith(String(y)))) list = [...list, ...ruleHolidays(y, region)];
  return list.filter((h) => h.date >= addDays(from, -3) && h.date <= addDays(to, 3));
}

/** England's usual school holidays (councils differ by a few days, so this is approximate). */
function schoolHoliday(d: string): string | null {
  const y = Number(d.slice(0, 4)), md = d.slice(5);
  if (md >= "12-20" || md <= "01-03") return "Christmas holidays";
  if (md >= "07-22" && md <= "09-02") return "Summer holidays";
  const e = easter(y);
  if (d >= addDays(e, -9) && d <= addDays(e, 8)) return "Easter holidays";
  const feb = nthWeekday(y, 2, 1, 3); if (d >= addDays(feb, -2) && d <= addDays(feb, 6)) return "February half-term";
  const may = lastWeekday(y, 5, 1); if (d >= addDays(may, -2) && d <= addDays(may, 6)) return "May half-term";
  const oct = lastWeekday(y, 10, 1); if (d >= addDays(oct, -2) && d <= addDays(oct, 6)) return "October half-term";
  return null;
}


/* ---------- reading what we need ---------- */

type Stay = { check_in: string; check_out: string };
async function staysOf(t: Sql, propertyId: string, from: string) {
  return t<Stay[]>`select to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out from bookings
    where property_id = ${propertyId} and kind in ('booking', 'blocked') and check_out > ${from} order by check_in`;
}

/** The host's average nightly rate for this listing over the last year, to suggest a base price. */
async function averageRate(t: Sql, propertyId: string) {
  const [r] = await t<{ adr: string | null; n: number }[]>`
    select sum(total) / nullif(sum(check_out - check_in), 0) as adr, count(*)::int as n from bookings
    where property_id = ${propertyId} and kind = 'booking' and total > 0 and check_in > current_date - 365 and (currency is null or currency = 'GBP')`;
  return r?.adr && r.n >= 2 ? Math.round(Number(r.adr)) : null;
}

/** How each month did for this host (all their listings), as percent above or below their average month. */
async function ownSeason(t: Sql): Promise<number[] | null> {
  const rows = await t<{ m: number; nights: number }[]>`
    select extract(month from d)::int as m, count(*)::int as nights from (
      select generate_series(check_in, check_out - 1, interval '1 day')::date as d from bookings
      where kind = 'booking' and check_in > current_date - 400 and check_out <= current_date) x group by 1`;
  const total = rows.reduce((n, r) => n + r.nights, 0);
  if (total < 120 || rows.length < 8) return null; // not enough history yet
  const avg = total / 12;
  return Array.from({ length: 12 }, (_, i) => { const n = rows.find((r) => r.m === i + 1)?.nights ?? 0; return Math.max(-20, Math.min(20, Math.round(((n - avg) / avg) * 15))); });
}

/** Share of nights booked in the last 180 days, across the host's listings. */
async function pastOccupancy(t: Sql, propertyId: string) {
  const [r] = await t<{ nights: number }[]>`
    select coalesce(sum(least(check_out, current_date) - greatest(check_in, current_date - 180)), 0)::int as nights from bookings
    where property_id = ${propertyId} and kind = 'booking' and check_out > current_date - 180 and check_in < current_date`;
  return Math.min(1, (r?.nights ?? 0) / 180);
}

/* ---------- working out the prices ---------- */

export type Factor = { k: string; label: string; pct: number };
export type Night = { night: string; price: number | null; booked: boolean; factors: Factor[]; manual: number | null; pushed: number | null; min: number | null };

/** Works out (and saves) every night of the next 12 months for one listing. */
export async function priceListing(accountId: string, propertyId: string): Promise<{ nights: number }> {
  await own(accountId, propertyId);
  const t = await pdb(accountId);
  const s = await settingsFor(accountId, propertyId);
  if (!s.enabled) return { nights: 0 };
  const today = ukToday(), last = addDays(today, HORIZON - 1);
  const facts = await listingFacts(propertyId);
  const area: AreaType = s.area_type ?? facts.guessedArea;
  const base = s.base ?? facts.profileBase ?? (await averageRate(t, propertyId)) ?? (await similarHomes(accountId, facts))?.median ?? null;
  if (!base) throw new HttpError(400, "Set a base price first.");
  await recordMarket(accountId, propertyId, facts, area).catch((e) => console.error("pricing market record failed", (e as Error).message));
  const auto = s.auto_events ? await nearbyEvents(facts.place) : [];
  const autoBy = new Map<string, { name: string; pct: number }>();
  for (const e of auto) {
    autoBy.set(e.date, { name: e.name, pct: Math.max(e.pct, autoBy.get(e.date)?.pct ?? 0) });
    // Big events fill the night before too (people arrive early).
    if (e.pct >= 20) { const b = addDays(e.date, -1); if (!autoBy.has(b)) autoBy.set(b, { name: `Night before ${e.name}`, pct: Math.round(e.pct / 2) }); }
  }
  const stays = await staysOf(t, propertyId, today);
  const booked = new Set<string>();
  for (const b of stays) for (let d = b.check_in < today ? today : b.check_in; d < b.check_out && d <= last; d = addDays(d, 1)) booked.add(d);
  const holidays = await bankHolidays(s.region, today, last);
  const hol = new Map(holidays.map((h) => [h.date, h.title]));
  const history = await ownSeason(t);
  const season = SEASONS[area].map((v, i) => Math.round((history ? (v + history[i]) / 2 : v) * (s.season_pct / 100)));
  const occ = s.pace ? await pastOccupancy(t, propertyId) : 0;
  const manual = new Map((await t<{ night: string; manual: string }[]>`
    select to_char(night, 'YYYY-MM-DD') as night, manual from pricing_nights where property_id = ${propertyId} and manual is not null and night >= ${today}`).map((r) => [r.night, Number(r.manual)]));

  // The usual minimum stay, and how long each run of free nights is (to let shorter stays fill gaps).
  const usualMin = Math.max(1, s.min_stay ?? (Number((await rawProfileOf(propertyId)).general?.min_stay) || 2));
  const runLen = new Map<string, number>();
  for (let d = today; d <= last; d = addDays(d, 1)) {
    if (booked.has(d) || runLen.has(d)) continue;
    const run: string[] = [];
    for (let x = d; x <= last && !booked.has(x); x = addDays(x, 1)) run.push(x);
    const closed = booked.has(addDays(run[run.length - 1], 1)); // ends at a stay (not just the end of the calendar)
    for (const x of run) runLen.set(x, closed ? run.length : 999);
  }
  const rows: { property_id: string; night: string; price: number | null; factors: Factor[]; min_nights: number | null }[] = [];
  for (let d = today, i = 0; d <= last; d = addDays(d, 1), i++) {
    if (booked.has(d)) { rows.push({ property_id: propertyId, night: d, price: null, factors: [], min_nights: null }); continue; }
    const f: Factor[] = [];
    const m = Number(d.slice(5, 7)) - 1;
    if (season[m]) f.push({ k: "season", label: new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }), pct: season[m] });
    const w = dow(d);
    if ((w === 5 || w === 6) && s.weekend_pct) f.push({ k: "weekend", label: w === 5 ? "Friday night" : "Saturday night", pct: s.weekend_pct });
    if (w === 0 && s.sunday_pct) f.push({ k: "weekend", label: "Sunday night", pct: s.sunday_pct });
    // Bank holidays: the night before one, and the whole weekend before a Monday one.
    const next = addDays(d, 1);
    const bh = hol.get(next) ?? ((w === 5 || w === 6) && [...hol.keys()].some((h) => dow(h) === 1 && daysBetween(d, h) > 0 && daysBetween(d, h) <= 3) ? [...hol.entries()].find(([h]) => dow(h) === 1 && daysBetween(d, h) > 0 && daysBetween(d, h) <= 3)?.[1] : undefined);
    const md = d.slice(5);
    if (md === "12-31") f.push({ k: "holiday", label: "New Year's Eve", pct: Math.max(40, s.holiday_pct * 2) });
    else if (md === "12-24" || md === "12-25") f.push({ k: "holiday", label: "Christmas", pct: Math.max(25, s.holiday_pct) });
    else if (bh && s.holiday_pct) f.push({ k: "holiday", label: `${bh} weekend`, pct: s.holiday_pct });
    const school = s.school_pct && s.region !== "scotland" ? schoolHoliday(d) : null;
    if (school) f.push({ k: "school", label: school, pct: s.school_pct });
    for (const e of s.events) if (d >= e.from && d <= e.to && e.pct) f.push({ k: "event", label: e.name || "Event", pct: e.pct });
    const ae = autoBy.get(d);
    if (ae && !s.events.some((e) => d >= e.from && d <= e.to)) f.push({ k: "event", label: ae.name, pct: ae.pct });
    // Big homes (sleeps 8+ or 4+ bedrooms): groups book weekends and holidays, rarely midweek.
    if (facts.group) {
      const busy = w === 5 || w === 6 || f.some((x) => x.k === "holiday" || x.k === "school");
      f.push(busy ? { k: "size", label: `Sleeps ${facts.sleeps ?? "8+"}: group demand`, pct: 5 } : { k: "size", label: `Sleeps ${facts.sleeps ?? "8+"}: quiet midweek`, pct: -5 });
    }
    // Gap between stays: one or two free nights with a stay either side.
    if (s.gap_pct) {
      let back = 0, fwd = 0;
      for (let x = addDays(d, -1); back < 3 && x >= today && !booked.has(x); x = addDays(x, -1)) back++;
      for (let x = addDays(d, 1); fwd < 3 && !booked.has(x) && x <= last; x = addDays(x, 1)) fwd++;
      const before = booked.has(addDays(d, -back - 1)), after = booked.has(addDays(d, fwd + 1));
      const gap = back + fwd + 1;
      if (before && after && gap <= 2) f.push({ k: "gap", label: gap === 1 ? "One night between stays" : "Two nights between stays", pct: -(gap === 1 ? s.gap_pct : Math.round(s.gap_pct / 2)) });
    }
    const lead = i;
    // Pace: in the next 90 days, how booked the fortnight around this night is against what's usual this far ahead.
    if (s.pace && lead <= 90 && occ > 0) {
      let n = 0, b = 0;
      for (let x = addDays(d, -7); x <= addDays(d, 7); x = addDays(x, 1)) { if (x < today || x === d) continue; n++; if (booked.has(x)) b++; }
      const expect = occ * (lead <= 14 ? 0.85 : lead <= 30 ? 0.65 : lead <= 60 ? 0.45 : 0.3);
      const pct = Math.max(-10, Math.min(15, Math.round(((n ? b / n : 0) - expect) * 40)));
      if (Math.abs(pct) >= 3) f.push({ k: "pace", label: pct > 0 ? "Booking up faster than usual" : "Booking slower than usual", pct });
    }
    if (lead < s.last_minute_days && s.last_minute_pct) {
      const pct = -Math.round(s.last_minute_pct * (1 - lead / Math.max(1, s.last_minute_days)) * 10) / 10;
      if (pct) f.push({ k: "timing", label: lead === 0 ? "Tonight" : lead === 1 ? "Tomorrow" : `In ${lead} days`, pct: Math.round(pct) });
    } else if (lead >= s.far_days && s.far_pct) f.push({ k: "timing", label: s.far_pct < 0 ? "Early-bird" : "Booked far ahead", pct: s.far_pct });

    let p = base;
    for (const x of f) p *= 1 + x.pct / 100;
    p = Math.round(p);
    if (s.floor != null) p = Math.max(p, s.floor);
    if (s.ceiling != null) p = Math.min(p, s.ceiling);
    if (manual.has(d)) p = manual.get(d)!;
    // Minimum stay: the usual one, or shorter so a gap between stays can be filled (down to one night), and one night
    // when it's last-minute.
    let min = usualMin;
    if (s.gap_min) {
      const run = runLen.get(d) ?? 999;
      if (run < usualMin) min = Math.max(1, run);
      if (lead < s.last_minute_days) min = 1;
      if (min < usualMin) f.push({ k: "minstay", label: `${min}-night stays allowed${run < usualMin ? " to fill the gap" : " (last minute)"}`, pct: 0 });
    }
    rows.push({ property_id: propertyId, night: d, price: p, factors: f, min_nights: min });
  }
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400).map((r) => ({ ...r, factors: JSON.stringify(r.factors) }));
    await t`insert into pricing_nights ${t(chunk, "property_id", "night", "price", "factors", "min_nights")}
      on conflict (property_id, night) do update set price = excluded.price, factors = excluded.factors, min_nights = excluded.min_nights`;
  }
  await t`delete from pricing_nights where property_id = ${propertyId} and night < ${today}`;
  await t`update pricing_settings set computed_at = now(), base = coalesce(base, ${base}) where property_id = ${propertyId}`;
  return { nights: rows.length };
}

/* ---------- sending prices to the booking sites ---------- */

/** Sends nights whose price changed since last time to Airbnb, Booking.com and Vrbo (through Repull). Booked nights are left alone. */
export async function pushPrices(accountId: string, propertyId: string) {
  const t = await pdb(accountId);
  const s = await settingsFor(accountId, propertyId);
  if (!s.enabled || !s.push) return { sent: 0 };
  const a = await getAccount(accountId);
  if (a?.repull_push_calendar === false) { await t`update pricing_settings set push_error = ${"You chose not to let TrustiHost change anything on the booking sites (Integrations)."} where property_id = ${propertyId}`; return { sent: 0 }; }
  const [p] = (await accountProperties(accountId)).filter((x) => x.id === propertyId);
  const key = await repullCred(a);
  if (!p?.repull_id || !key) { await t`update pricing_settings set push_error = ${"Connect this listing to a booking site first (Integrations)."} where property_id = ${propertyId}`; return { sent: 0 }; }
  const rows = await t<{ night: string; price: string; min_nights: number | null }[]>`
    select to_char(night, 'YYYY-MM-DD') as night, price, min_nights from pricing_nights
    where property_id = ${propertyId} and price is not null and night >= ${ukToday()}
      and (pushed is null or pushed <> price or (min_nights is not null and pushed_min is distinct from min_nights)) order by night`;
  // Nights with the same price and minimum stay go together in one call.
  const groups = new Map<string, { price: number; min: number | null; dates: string[] }>();
  for (const r of rows) {
    const price = Number(r.price), min = s.gap_min ? r.min_nights : null, k = `${price}|${min ?? ""}`;
    const g = groups.get(k) ?? { price, min, dates: [] };
    g.dates.push(r.night); groups.set(k, g);
  }
  let sent = 0;
  try {
    for (const g of groups.values()) {
      for (let i = 0; i < g.dates.length; i += 365) {
        const chunk = g.dates.slice(i, i + 365);
        await repull(key, "PUT", `/v1/availability/${encodeURIComponent(p.repull_id)}`, { body: { dates: chunk, price: g.price, ...(g.min ? { minNights: g.min } : {}) }, priceWrite: true });
        await t`update pricing_nights set pushed = price, pushed_min = min_nights where property_id = ${propertyId} and night = any(${chunk})`;
        sent += chunk.length;
      }
    }
    await t`update pricing_settings set pushed_at = now(), push_error = null where property_id = ${propertyId}`;
  } catch (e) {
    await t`update pricing_settings set push_error = ${(e as Error).message.slice(0, 300)} where property_id = ${propertyId}`;
    throw e;
  }
  return { sent };
}

/** Dynamic Pricing sets this listing's prices on the booking sites only when it's on and "Send to booking sites" is on. */
export async function dynamicControls(accountId: string, propertyId: string) {
  const s = await settingsFor(accountId, propertyId);
  return s.enabled && s.push;
}

/**
 * Prices set by hand (or the standard price) sent to Airbnb, Booking.com and Vrbo through Repull, for listings where
 * Dynamic Pricing isn't sending prices. Booked nights don't matter: the booking sites keep the price the guest paid.
 * Returns a note for the host instead of failing the save when it can't send.
 */
export async function pushManualPrices(accountId: string, propertyId: string, from: string, to: string): Promise<{ sent: number; note: string | null }> {
  if (await dynamicControls(accountId, propertyId)) return { sent: 0, note: null };
  const a = await getAccount(accountId);
  if (a?.repull_push_calendar === false) return { sent: 0, note: "Saved in TrustiHost only: you chose not to let TrustiHost change the booking sites (Integrations)." };
  const [p] = (await accountProperties(accountId)).filter((x) => x.id === propertyId);
  const key = await repullCred(a);
  if (!p?.repull_id || !key) return { sent: 0, note: null };
  const today = ukToday();
  if (from < today) from = today;
  if (to < from) return { sent: 0, note: null };
  const end = (() => { const x = new Date(to + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); })();
  const r = (await nightlyRates([propertyId], from, end))[propertyId];
  if (!r) return { sent: 0, note: null };
  const groups = new Map<string, { price: number; min: number | null; dates: string[] }>();
  for (let d = from; d <= to; ) {
    const day = r.days[d];
    const dow = new Date(d + "T00:00:00Z").getUTCDay();
    const price = day?.price ?? ((dow === 5 || dow === 6) && r.weekend ? r.weekend : r.base);
    const minRaw = day?.min ?? r.minStay;
    const min = minRaw && minRaw >= 1 && minRaw <= 30 ? minRaw : null;
    if (price && price > 0) {
      const k = `${price}|${min ?? ""}`;
      const g = groups.get(k) ?? { price, min, dates: [] };
      g.dates.push(d); groups.set(k, g);
    }
    const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10);
  }
  if (!groups.size) return { sent: 0, note: "Saved in TrustiHost. Set a standard price for this listing so it can be sent to the booking sites." };
  let sent = 0;
  try {
    for (const g of groups.values()) for (let i = 0; i < g.dates.length; i += 365) {
      const chunk = g.dates.slice(i, i + 365);
      await repull(key, "PUT", `/v1/availability/${encodeURIComponent(p.repull_id)}`, { body: { dates: chunk, price: g.price, ...(g.min ? { minNights: g.min } : {}) }, priceWrite: true });
      sent += chunk.length;
    }
  } catch (e) {
    return { sent, note: `Saved in TrustiHost, but the booking sites didn't accept it: ${(e as Error).message.slice(0, 200)}` };
  }
  return { sent, note: null };
}

/** Check-in / check-out rules set on the calendar, sent to the booking sites (whether or not Dynamic Pricing is on). */
export async function pushArrivalRules(accountId: string, propertyId: string, from: string, to: string): Promise<string | null> {
  const a = await getAccount(accountId);
  if (a?.repull_push_calendar === false) return null;
  const [p] = (await accountProperties(accountId)).filter((x) => x.id === propertyId);
  const key = await repullCred(a);
  if (!p?.repull_id || !key) return null;
  const today = ukToday();
  if (from < today) from = today;
  if (to < from) return null;
  const end = (() => { const x = new Date(to + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); })();
  const r = (await nightlyRates([propertyId], from, end))[propertyId];
  const groups = new Map<string, string[]>();
  for (let d = from; d <= to; ) {
    const day = r?.days[d];
    const k = `${!!day?.noIn}|${!!day?.noOut}`;
    groups.set(k, [...(groups.get(k) ?? []), d]);
    const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10);
  }
  try {
    for (const [k, dates] of groups) {
      const [noIn, noOut] = k.split("|").map((v) => v === "true");
      for (let i = 0; i < dates.length; i += 365)
        await repull(key, "PUT", `/v1/availability/${encodeURIComponent(p.repull_id)}`, { body: { dates: dates.slice(i, i + 365), closedToArrival: noIn, closedToDeparture: noOut } });
    }
  } catch (e) { return `Check-in/check-out rules saved in TrustiHost, but the booking sites didn't accept them: ${(e as Error).message.slice(0, 200)}`; }
  return null;
}

/** For the calendar: listings where Dynamic Pricing sets the prices, with its price for each night in the range. */
export async function dynamicPrices(accountId: string, propertyIds: string[], from: string, to: string) {
  const out: Record<string, Record<string, number>> = {};
  if (!propertyIds.length) return out;
  const t = await pdb(accountId);
  const on = await t<{ property_id: string }[]>`select property_id::text from pricing_settings where enabled and push and property_id::text = any(${propertyIds})`;
  if (!on.length) return out;
  const rows = await t<{ property_id: string; night: string; price: string }[]>`select property_id::text, to_char(night, 'YYYY-MM-DD') as night, price from pricing_nights
    where property_id::text = any(${on.map((r) => r.property_id)}) and night >= ${from} and night < ${to} and price is not null`;
  for (const r of on) out[r.property_id] = {};
  for (const r of rows) out[r.property_id][r.night] = Number(r.price);
  return out;
}

/* ---------- settings ---------- */

/** Every read or change goes through here first: the listing must belong to this host. */
async function own(accountId: string, propertyId: string) {
  const props = await accountProperties(accountId);
  if (!props.some((p) => p.id === propertyId)) throw new HttpError(404, "Listing not found.");
}

export async function settingsFor(accountId: string, propertyId: string): Promise<Settings> {
  const t = await pdb(accountId);
  const [r] = await t<Record<string, unknown>[]>`select * from pricing_settings where property_id = ${propertyId}`;
  return r ? toSettings(r) : { property_id: propertyId, ...DEFAULTS };
}

const int = (v: unknown, lo: number, hi: number, label: string) => {
  const n = Number(v);
  if (!Number.isFinite(n) || Math.round(n) < lo || Math.round(n) > hi) throw new HttpError(400, `${label} must be between ${lo} and ${hi}.`);
  return Math.round(n);
};
const money = (v: unknown, label: string) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[£,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 100000) throw new HttpError(400, `${label} must be a price, like 120.`);
  return Math.round(n * 100) / 100;
};
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function saveSettings(accountId: string, propertyId: string, b: Record<string, unknown>) {
  await own(accountId, propertyId);
  const cur = await settingsFor(accountId, propertyId);
  const n: Settings = {
    ...cur,
    enabled: typeof b.enabled === "boolean" ? b.enabled : cur.enabled,
    push: typeof b.push === "boolean" ? b.push : cur.push,
    base: b.base !== undefined ? money(b.base, "Base price") : cur.base,
    floor: b.floor !== undefined ? money(b.floor, "Lowest price") : cur.floor,
    ceiling: b.ceiling !== undefined ? money(b.ceiling, "Highest price") : cur.ceiling,
    region: ["england-and-wales", "scotland", "northern-ireland"].includes(String(b.region)) ? String(b.region) : cur.region,
    weekend_pct: b.weekend_pct !== undefined ? int(b.weekend_pct, -50, 100, "Weekend change") : cur.weekend_pct,
    holiday_pct: b.holiday_pct !== undefined ? int(b.holiday_pct, -50, 100, "Bank holiday change") : cur.holiday_pct,
    school_pct: b.school_pct !== undefined ? int(b.school_pct, -50, 100, "School holiday change") : cur.school_pct,
    season_pct: b.season_pct !== undefined ? int(b.season_pct, 0, 200, "Season strength") : cur.season_pct,
    last_minute_days: b.last_minute_days !== undefined ? int(b.last_minute_days, 0, 60, "Last-minute days") : cur.last_minute_days,
    last_minute_pct: b.last_minute_pct !== undefined ? int(b.last_minute_pct, 0, 60, "Last-minute discount") : cur.last_minute_pct,
    far_days: b.far_days !== undefined ? int(b.far_days, 14, 365, "Far-ahead days") : cur.far_days,
    far_pct: b.far_pct !== undefined ? int(b.far_pct, -50, 50, "Far-ahead change") : cur.far_pct,
    gap_pct: b.gap_pct !== undefined ? int(b.gap_pct, 0, 60, "Gap-night discount") : cur.gap_pct,
    pace: typeof b.pace === "boolean" ? b.pace : cur.pace,
    area_type: b.area_type === null || b.area_type === "" ? null : ["city", "town", "seaside", "countryside"].includes(String(b.area_type)) ? (b.area_type as AreaType) : cur.area_type,
    sunday_pct: b.sunday_pct !== undefined ? int(b.sunday_pct, -50, 50, "Sunday change") : cur.sunday_pct,
    auto_events: typeof b.auto_events === "boolean" ? b.auto_events : cur.auto_events,
    min_stay: b.min_stay === null || b.min_stay === "" ? null : b.min_stay !== undefined ? int(b.min_stay, 1, 30, "Usual minimum stay") : cur.min_stay,
    gap_min: typeof b.gap_min === "boolean" ? b.gap_min : cur.gap_min,
    events: Array.isArray(b.events) ? b.events.slice(0, 60).filter((e): e is Event => !!e && typeof e === "object").map((e) => {
      if (!isDate(e.from) || !isDate(e.to) || e.to < e.from) throw new HttpError(400, "Each event needs a start and end date.");
      return { name: String(e.name ?? "").trim().slice(0, 80) || "Event", from: e.from, to: e.to, pct: int(e.pct, -50, 300, "Event change") };
    }) : cur.events,
  };
  if (n.floor != null && n.ceiling != null && n.floor > n.ceiling) throw new HttpError(400, "The lowest price can't be above the highest.");
  const t = await pdb(accountId);
  const [had] = await t<{ n: number }[]>`select count(*)::int as n from pricing_settings where property_id = ${propertyId}`;
  if (n.enabled && (!had?.n || n.base == null)) {
    const facts = await listingFacts(propertyId);
    // First time on: start from what suits this kind of area (the host can change any of it).
    if (!had?.n) Object.assign(n, PRESETS[n.area_type ?? facts.guessedArea], typeof b.weekend_pct === "number" ? { weekend_pct: b.weekend_pct } : {});
    n.base ??= facts.profileBase ?? (await averageRate(t, propertyId)) ?? (await similarHomes(accountId, facts))?.median ?? null;
    if (n.base == null) throw new HttpError(400, "Add a base price: the usual price for a quiet weeknight.");
  }
  await t`insert into pricing_settings (property_id, enabled, push, base, floor, ceiling, region, weekend_pct, holiday_pct, school_pct, season_pct,
      last_minute_days, last_minute_pct, far_days, far_pct, gap_pct, pace, events, area_type, sunday_pct, auto_events, min_stay, gap_min, updated_at)
    values (${propertyId}, ${n.enabled}, ${n.push}, ${n.base}, ${n.floor}, ${n.ceiling}, ${n.region}, ${n.weekend_pct}, ${n.holiday_pct}, ${n.school_pct}, ${n.season_pct},
      ${n.last_minute_days}, ${n.last_minute_pct}, ${n.far_days}, ${n.far_pct}, ${n.gap_pct}, ${n.pace}, ${t.json(n.events)}, ${n.area_type}, ${n.sunday_pct}, ${n.auto_events}, ${n.min_stay}, ${n.gap_min}, now())
    on conflict (property_id) do update set enabled = excluded.enabled, push = excluded.push, base = excluded.base, floor = excluded.floor, ceiling = excluded.ceiling,
      region = excluded.region, weekend_pct = excluded.weekend_pct, holiday_pct = excluded.holiday_pct, school_pct = excluded.school_pct, season_pct = excluded.season_pct,
      last_minute_days = excluded.last_minute_days, last_minute_pct = excluded.last_minute_pct, far_days = excluded.far_days, far_pct = excluded.far_pct,
      gap_pct = excluded.gap_pct, pace = excluded.pace, events = excluded.events, area_type = excluded.area_type, sunday_pct = excluded.sunday_pct,
      auto_events = excluded.auto_events, min_stay = excluded.min_stay, gap_min = excluded.gap_min, updated_at = now()`;
  if (!n.enabled) await t`delete from pricing_nights where property_id = ${propertyId} and manual is null`;
  // Dynamic Pricing stopped sending prices: the prices set by hand (or the standard price) go back on the booking sites.
  if (cur.enabled && cur.push && !(n.enabled && n.push)) {
    const today = ukToday(), x = new Date(today + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + 364);
    await pushManualPrices(accountId, propertyId, today, x.toISOString().slice(0, 10)).catch((e) => console.error("manual prices push failed", propertyId, e));
  }
  return n;
}

/** The host prices one night (or a few) by hand, or hands them back to the engine (price null). */
export async function setManual(accountId: string, propertyId: string, nights: string[], price: number | null) {
  await own(accountId, propertyId);
  const t = await pdb(accountId);
  const list = nights.filter(isDate).slice(0, 366);
  if (!list.length) throw new HttpError(400, "Pick a night.");
  if (price != null && !(price > 0 && price <= 100000)) throw new HttpError(400, "Enter a price, like 120.");
  for (const night of list) {
    await t`insert into pricing_nights (property_id, night, manual, price) values (${propertyId}, ${night}, ${price}, ${price})
      on conflict (property_id, night) do update set manual = excluded.manual, price = coalesce(excluded.manual, pricing_nights.price)`;
  }
}

/* ---------- reading for the page ---------- */

export async function pricingOverview(accountId: string) {
  const t = await pdb(accountId);
  const props = (await accountProperties(accountId)).filter((p) => p.active);
  const rows = await t<Record<string, unknown>[]>`select * from pricing_settings`;
  const byId = new Map(rows.map((r) => [String(r.property_id), toSettings(r)]));
  const today = ukToday();
  const next = await t<{ property_id: string; avg: string | null; free: number }[]>`
    select property_id::text, avg(price) as avg, count(*) filter (where price is not null)::int as free from pricing_nights
    where night >= ${today} and night < ${addDays(today, 30)} group by property_id`;
  const nx = new Map(next.map((r) => [r.property_id, r]));
  return props.map((p) => {
    const s = byId.get(p.id) ?? { property_id: p.id, ...DEFAULTS };
    const n = nx.get(p.id);
    return { id: p.id, name: p.name, connected: !!p.repull_id, settings: s, next30: n?.avg ? Math.round(Number(n.avg)) : null, free30: n?.free ?? null };
  });
}

export type Insight = { facts: ListingFacts; area: AreaType; areaName: string; comps: Awaited<ReturnType<typeof similarHomes>>; events: { date: string; name: string; pct: number }[]; eventsOn: boolean; avgRate: number | null };
export async function listingInsight(accountId: string, propertyId: string): Promise<Insight> {
  await own(accountId, propertyId);
  const t = await pdb(accountId);
  const s = await settingsFor(accountId, propertyId);
  const facts = await listingFacts(propertyId);
  const area = s.area_type ?? facts.guessedArea;
  const [comps, events, avgRate] = await Promise.all([
    similarHomes(accountId, facts).catch(() => null),
    nearbyEvents(facts.place).catch(() => []),
    averageRate(t, propertyId),
  ]);
  return { facts, area, areaName: AREA_NAMES[area], comps, events: events.filter((e) => e.pct >= 20).slice(0, 12), eventsOn: !!process.env.TICKETMASTER_API_KEY?.trim(), avgRate };
}

export async function listingNights(accountId: string, propertyId: string, from: string, days: number): Promise<{ settings: Settings; suggestedBase: number | null; nights: Night[] }> {
  await own(accountId, propertyId);
  const t = await pdb(accountId);
  const settings = await settingsFor(accountId, propertyId);
  const to = addDays(from, days - 1);
  const rows = await t<{ night: string; price: string | null; factors: Factor[]; manual: string | null; pushed: string | null; min_nights: number | null }[]>`
    select to_char(night, 'YYYY-MM-DD') as night, price, factors, manual, pushed, min_nights from pricing_nights where property_id = ${propertyId} and night between ${from} and ${to} order by night`;
  const stays = await staysOf(t, propertyId, from);
  const booked = new Set<string>();
  for (const b of stays) for (let d = b.check_in; d < b.check_out; d = addDays(d, 1)) booked.add(d);
  const by = new Map(rows.map((r) => [r.night, r]));
  const nights: Night[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const r = by.get(d);
    nights.push({ night: d, booked: booked.has(d), price: r?.price != null ? Number(r.price) : null, factors: r?.factors ?? [], manual: r?.manual != null ? Number(r.manual) : null, pushed: r?.pushed != null ? Number(r.pushed) : null, min: r?.min_nights ?? null });
  }
  const facts = await listingFacts(propertyId).catch(() => null);
  return { settings, suggestedBase: facts?.profileBase ?? (await averageRate(t, propertyId)) ?? (facts ? (await similarHomes(accountId, facts).catch(() => null))?.median ?? null : null), nights };
}

/* ---------- the daily run ---------- */

/** Prices (and, where switched on, sends) every listing with Dynamic Pricing on for one host. */
export async function runAccount(accountId: string, deadline = Date.now() + 60_000) {
  const t = await pdb(accountId);
  const on = await t<{ property_id: string }[]>`select property_id::text from pricing_settings where enabled`;
  let priced = 0, sent = 0, failed = 0;
  for (const r of on) {
    if (Date.now() > deadline) break;
    try { await priceListing(accountId, r.property_id); priced++; sent += (await pushPrices(accountId, r.property_id)).sent; }
    catch (e) { failed++; console.error("pricing failed", accountId, r.property_id, (e as Error).message); }
  }
  return { priced, sent, failed };
}

/** For the daily cron: every host whose prices haven't been worked out today yet. */
export async function runAll(budgetMs = 270_000) {
  const s = await db();
  const accounts = await s<{ id: string }[]>`select id from accounts where is_owner or plan_status in ('free', 'trialing', 'active', 'past_due') order by created_at`;
  const stop = Date.now() + budgetMs;
  const today = ukToday();
  let hosts = 0, priced = 0, sent = 0;
  for (const a of accounts) {
    if (Date.now() > stop) break;
    // Every listing feeds the anonymised "similar homes nearby" figures, whether or not its host uses Dynamic Pricing.
    try {
      for (const p of (await accountProperties(a.id)).filter((x) => x.active)) {
        if (Date.now() > stop) break;
        const facts = await listingFacts(p.id);
        if (facts.place) await recordMarket(a.id, p.id, facts, facts.guessedArea);
      }
    } catch (e) { console.error("pricing market refresh failed for", a.id, (e as Error).message); }
    try {
      const t = await pdb(a.id);
      const [due] = await t<{ n: number }[]>`select count(*)::int as n from pricing_settings where enabled and (computed_at is null or (computed_at at time zone 'Europe/London')::date < ${today})`;
      if (!due?.n) continue;
      const r = await runAccount(a.id, stop);
      hosts++; priced += r.priced; sent += r.sent;
    } catch (e) { console.error("pricing run failed for", a.id, (e as Error).message); }
  }
  return { hosts, priced, sent };
}
