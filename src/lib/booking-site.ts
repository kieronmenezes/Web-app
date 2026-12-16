import { randomBytes } from "node:crypto";
import { db } from "./db";
import { bad, slugify } from "./http";
import { decrypt } from "./crypto";
import { channelDb } from "./channels";
import { coverKeys, pdb, photoUrl, rawProfile } from "./property-profile-server";
import { CANCEL_POLICIES, type ProfileData } from "./property-profile";
import { COLOURS, STYLES } from "./booking-site-options";
import { dynamicPrices } from "./pricing";
export { COLOURS, STYLES };

/**
 * Each host's free direct booking website at /stay/<handle>. The layout is fixed; hosts choose a few things
 * (name, logo, colour, font style, big photo, words and contact details) and which listings are on it.
 * Listings use the prices, rules, photos and policies already set on each listing.
 */

const SCHEMA = `
create table if not exists booking_sites (
  account_id uuid primary key,
  handle text not null unique,
  enabled boolean not null default false,
  settings jsonb not null default '{}'::jsonb,
  logo bytea, logo_type text, logo_v int not null default 0,
  updated_at timestamptz not null default now()
);
create table if not exists site_requests (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  property_id uuid not null,
  ref text not null unique,
  token text not null unique,
  status text not null default 'request',
  check_in date not null, check_out date not null, guests int not null,
  name text not null, email text not null, phone text not null default '', message text not null default '',
  total numeric(12,2), currency text, lines jsonb not null default '[]'::jsonb,
  booking_id uuid, ip text,
  created_at timestamptz not null default now(), decided_at timestamptz
);
create index if not exists site_requests_account_idx on site_requests(account_id, created_at desc);
-- Guest details, the signed rental agreement and card payments (through the host's own Stripe account).
alter table site_requests add column if not exists details jsonb not null default '{}'::jsonb;
alter table site_requests add column if not exists agreement text;
alter table site_requests add column if not exists signed_name text;
alter table site_requests add column if not exists signature text;
alter table site_requests add column if not exists signed_at timestamptz;
alter table site_requests add column if not exists signed_ip text;
alter table site_requests add column if not exists paid numeric(12,2) not null default 0;
alter table site_requests add column if not exists paid_at timestamptz;
alter table site_requests add column if not exists pay_session text;
alter table site_requests add column if not exists pay_account text;
alter table site_requests add column if not exists payments jsonb not null default '[]'::jsonb;
alter table booking_sites add column if not exists stripe_account text;
alter table booking_sites add column if not exists stripe_ready boolean not null default false;
`;
let ready: Promise<unknown> | null = null;
export async function sdb() {
  const s = await pdb();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

/* ---------- what hosts can change ---------- */

export type SiteSettings = {
  name: string; headline: string; intro: string; about: string;
  colour: string; style: string; hero: string; email: string; phone: string; whatsapp: string; instagram: string;
  slogan: string; slogan_photo: string; privacy: string; terms: string;
  /** Rental agreement guests sign when they book ("" = use the standard one), whether signing is required, and card payments. */
  agreement: string; sign: string; card: string;
};
export type Site = { account_id: string; handle: string; enabled: boolean; settings: SiteSettings; logo_v: number; has_logo: boolean };

const DEFAULTS: SiteSettings = { name: "", headline: "Book direct for the best price", intro: "Stay with us and book straight from the host: no booking site fees.", about: "", colour: "forest", style: "modern", hero: "", email: "", phone: "", whatsapp: "", instagram: "", slogan: "", slogan_photo: "", privacy: "", terms: "" , agreement: "", sign: "on", card: "" };

export async function siteFor(accountId: string, accountName = ""): Promise<Site> {
  const s = await sdb();
  let [r] = await s<{ account_id: string; handle: string; enabled: boolean; settings: Partial<SiteSettings>; logo_v: number; has_logo: boolean }[]>`
    select account_id, handle, enabled, settings, logo_v, logo is not null as has_logo from booking_sites where account_id = ${accountId}`;
  if (!r) {
    const base = slugify(accountName || "stays").slice(0, 40) || "stays";
    let handle = base;
    for (let n = 2; (await s`select 1 from booking_sites where handle = ${handle}`).length; n++) handle = `${base}-${n}`;
    const rows = await s<typeof r[]>`insert into booking_sites (account_id, handle, settings) values (${accountId}, ${handle}, ${s.json({ name: accountName } as never)})
      on conflict (account_id) do update set account_id = excluded.account_id returning account_id, handle, enabled, settings, logo_v, logo is not null as has_logo`;
    r = rows[0];
  }
  return { ...r, settings: { ...DEFAULTS, name: accountName, ...r.settings } };
}

export async function siteByHandle(handle: string) {
  if (!/^[a-z0-9-]{2,60}$/.test(handle)) return null;
  const s = await sdb();
  const [r] = await s<{ account_id: string; handle: string; enabled: boolean; settings: Partial<SiteSettings>; logo_v: number; has_logo: boolean; account_name: string }[]>`
    select b.account_id, b.handle, b.enabled, b.settings, b.logo_v, b.logo is not null as has_logo, a.name as account_name
    from booking_sites b join accounts a on a.id = b.account_id where b.handle = ${handle}`;
  if (!r) return null;
  return { ...r, settings: { ...DEFAULTS, name: r.account_name, ...r.settings } as SiteSettings };
}

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export function cleanSettings(v: Record<string, unknown>, prev: SiteSettings): SiteSettings {
  const out = { ...prev };
  const t = (k: keyof SiteSettings, max: number) => { if (k in v) out[k] = clip(v[k], max); };
  t("name", 60); t("headline", 90); t("intro", 300); t("about", 1500); t("phone", 30); t("whatsapp", 30); t("hero", 24);
  t("slogan", 60); t("slogan_photo", 24); t("privacy", 8000); t("terms", 8000); t("agreement", 20000);
  if ("sign" in v) out.sign = v.sign === "on" || v.sign === true ? "on" : "";
  if ("card" in v) out.card = v.card === "on" || v.card === true ? "on" : "";
  if ("email" in v) { const e = clip(v.email, 120); if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) bad("Enter a valid email address, or leave it empty."); out.email = e; }
  if ("instagram" in v) out.instagram = clip(v.instagram, 40).replace(/^@/, "").replace(/[^A-Za-z0-9._]/g, "");
  if ("colour" in v) { if (!COLOURS.some((c) => c.v === v.colour)) bad("Choose one of the colours."); out.colour = String(v.colour); }
  if ("style" in v) { if (!STYLES.some((c) => c.v === v.style)) bad("Choose one of the styles."); out.style = String(v.style); }
  if (!out.name) bad("Give your website a name.");
  return out;
}

export function handleProblem(h: string) {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(h)) return "Use 3–40 lowercase letters, numbers or hyphens (not at the start or end).";
  return null;
}

/* ---------- listings on the site ---------- */

export type SiteListing = {
  id: string; slug: string; name: string; city: string; title: string; summary: string; type: string;
  bedrooms: number | null; beds: number | null; bathrooms: number | null; sleeps: number | null;
  nightly: number | null; currency: string; cover: string | null; instant: boolean;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function listingOf(p: { id: string; slug: string; name: string; city: string }, d: ProfileData, cover: string | null): SiteListing {
  const e = d.essentials ?? {};
  return {
    id: p.id, slug: p.slug, name: p.name, city: p.city, title: txt(e.listing_title) || p.name, summary: txt(e.summary), type: txt(e.type),
    bedrooms: num(e.bedrooms), beds: num(e.beds), bathrooms: num(e.bathrooms), sleeps: num(e.sleeps),
    nightly: num(d.base?.nightly) && d.base.nightly > 0 ? withMarkup(d.base.nightly, d) : null, currency: txt(d.base?.currency) || "GBP",
    cover: cover ? photoUrl(cover) : null, instant: d.instant?.direct === true,
  };
}

/** Every listing of the account, and whether it's on the website (its "Take direct bookings" switch). */
export async function accountListings(accountId: string) {
  const s = await sdb();
  const props = await s<{ id: string; slug: string; name: string; city: string; active: boolean }[]>`
    select id, slug, name, city, active from properties where account_id = ${accountId} order by name`;
  const ids = props.map((p) => p.id);
  const profiles = ids.length ? await s<{ property_id: string; data: ProfileData }[]>`select property_id, data from property_profiles where property_id = any(${ids})` : [];
  const covers = await coverKeys(ids);
  const byId = new Map(profiles.map((r) => [r.property_id, r.data]));
  return props.map((p) => {
    const d = byId.get(p.id) ?? {};
    return { ...listingOf(p, d, covers.get(p.id) ?? null), active: p.active, onSite: p.active && d.site?.enabled === true };
  });
}

export async function siteListings(accountId: string) {
  return (await accountListings(accountId)).filter((l) => l.onSite);
}

const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
/** Everything a guest would call an amenity, including "Pets allowed" from the house rules. */
function amenitiesOf(d: ProfileData) {
  const out = [...list(d.amenities?.list), ...txt(d.amenities?.extra).split(",").map((x) => x.trim()).filter(Boolean)];
  if (d.rules?.pets === "Allowed") out.push("Pets allowed");
  return [...new Set(out)];
}
const coords = (d: ProfileData) => {
  const lat = num(d.repull?.lat ?? d.hostaway?.lat), lng = num(d.repull?.lng ?? d.hostaway?.lng); // older listings kept Hostaway's map position
  return lat !== null && lng !== null && (lat !== 0 || lng !== 0) ? { lat, lng } : null;
};

export type SiteCard = SiteListing & { photos: string[]; amenities: string[]; at: { lat: number; lng: number } | null };

/** The listings on the website, with a few photos and amenities each, for the home and listings pages. */
export async function siteCards(accountId: string): Promise<SiteCard[]> {
  const s = await sdb();
  const props = await s<{ id: string; slug: string; name: string; city: string }[]>`
    select id, slug, name, city from properties where account_id = ${accountId} and active order by name`;
  const ids = props.map((p) => p.id);
  if (!ids.length) return [];
  const profiles = await s<{ property_id: string; data: ProfileData }[]>`select property_id, data from property_profiles where property_id = any(${ids})`;
  const photos = await s<{ property_id: string; key: string }[]>`select property_id, key from (
    select property_id, key, row_number() over (partition by property_id order by position, created_at) as n from property_photos where property_id = any(${ids})) x where n <= 5 order by n`;
  const byId = new Map(profiles.map((r) => [r.property_id, r.data]));
  return props.filter((p) => byId.get(p.id)?.site?.enabled === true).map((p) => {
    const d = byId.get(p.id)!;
    const pics = photos.filter((x) => x.property_id === p.id).map((x) => x.key);
    return { ...listingOf(p, d, pics[0] ?? null), photos: pics.map(photoUrl), amenities: amenitiesOf(d), at: coords(d) };
  });
}

export async function siteListing(accountId: string, slug: string) {
  const s = await sdb();
  const [p] = await s<{ id: string; slug: string; name: string; city: string; address: string; active: boolean }[]>`
    select id, slug, name, city, address, active from properties where account_id = ${accountId} and slug = ${slug}`;
  if (!p || !p.active) return null;
  const d = await rawProfile(p.id);
  if (d.site?.enabled !== true) return null;
  const photos = await s<{ key: string; caption: string }[]>`select key, caption from property_photos where property_id = ${p.id} order by position, created_at`;
  const policy = CANCEL_POLICIES.find((c) => c.v === d.cancellation?.direct);
  const a = d.arrival ?? {}, r = d.rules ?? {}, l = d.location ?? {};
  const time = (t: string) => { const [h, m] = t.split(":").map(Number); if (!Number.isFinite(h)) return t; const ap = h >= 12 ? "pm" : "am"; const h12 = h % 12 || 12; return m ? `${h12}:${String(m).padStart(2, "0")} ${ap}` : `${h12} ${ap}`; };
  const rules: [string, string][] = [];
  if (txt(a.checkin_from)) rules.push(["Check-in", `from ${time(txt(a.checkin_from))}${txt(a.checkin_until) ? ` to ${time(txt(a.checkin_until))}` : ""}`]);
  if (txt(a.checkout_by)) rules.push(["Check-out", `by ${time(txt(a.checkout_by))}`]);
  if (r.pets) rules.push(["Pets", String(r.pets).toLowerCase()]);
  if (r.smoking) rules.push(["Smoking", String(r.smoking).toLowerCase()]);
  if (r.parties) rules.push(["Parties and events", String(r.parties).toLowerCase()]);
  if (r.children) rules.push(["Children", String(r.children).toLowerCase()]);
  if (r.quiet_from && r.quiet_to) rules.push(["Quiet hours", `${time(r.quiet_from)} to ${time(r.quiet_to)}`]);
  if (num(d.general?.min_stay) && d.general.min_stay > 1) rules.push(["Minimum stay", `${d.general.min_stay} nights`]);
  return {
    listing: listingOf(p, d, photos[0]?.key ?? null),
    photos: photos.map((x) => ({ url: photoUrl(x.key), caption: x.caption })),
    amenities: amenitiesOf(d),
    area: [txt(l.area), p.city].filter(Boolean).join(", "), gettingThere: txt(l.getting_there),
    postcode: txt(l.postcode), country: txt(l.country),
    rules, houseRules: txt(r.house_rules),
    policy: policy ? { name: policy.l, text: policy.d ?? "" } : null,
    minStay: num(d.general?.min_stay) ?? 1,
    at: coords(d),
  };
}

/* ---------- prices and availability ---------- */

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const at = (d: string) => Date.parse(d + "T00:00:00Z");
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (x: number) => Math.round(x * 100) / 100;
function withMarkup(price: number, d: ProfileData) { const m = num(d.markups?.direct) ?? 0; return round2(price * (1 + m / 100)); }
const todayUk = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const NOTICE: Record<string, number> = { "Same day": 0, "1 day": 1, "2 days": 2, "3 days": 3, "7 days": 7 };
const WINDOW: Record<string, number> = { "3 months": 92, "6 months": 183, "9 months": 274, "12 months": 366, "24 months": 731, "Any future date": 3650 };
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Nights that can't be booked (taken by a booking or block, plus the host's gap between stays). */
async function takenNights(accountId: string, propertyId: string, from: string, to: string, gap: number) {
  const c = await channelDb(accountId);
  const rows = await c<{ check_in: string; check_out: string }[]>`
    select to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out from bookings
    where property_id = ${propertyId} and kind in ('booking', 'blocked') and check_in < ${iso(at(to) + gap * DAY)} and check_out > ${iso(at(from) - gap * DAY)}`;
  const out = new Set<string>();
  for (const b of rows) for (let t = at(b.check_in) - gap * DAY; t < at(b.check_out) + gap * DAY; t += DAY) out.add(iso(t));
  return out;
}

/** The calendar guests see: which nights are free and each night's price, from today for `days` days. */
export async function siteCalendar(accountId: string, propertyId: string, from: string, days = 120) {
  const d = await rawProfile(propertyId);
  const start = DATE.test(from) && from > todayUk() ? from : todayUk();
  const end = iso(at(start) + Math.min(days, 400) * DAY);
  const taken = await takenNights(accountId, propertyId, start, end, num(d.booking_rules?.prep_days) ?? 0);
  const s = await sdb();
  const over = await s<{ day: string; price: string | null; min_stay: number | null; no_checkin: boolean; no_checkout: boolean }[]>`
    select to_char(day, 'YYYY-MM-DD') as day, price, min_stay, no_checkin, no_checkout from property_days where property_id = ${propertyId} and day >= ${start} and day < ${end}`;
  const byDay = new Map(over.map((o) => [o.day, o]));
  // Dynamic Pricing (when on and sending prices) is what the Calendar and the booking sites show, so the website uses it too.
  const dyn = (await dynamicPrices(accountId, [propertyId], start, end).catch(() => ({} as Record<string, Record<string, number>>)))[propertyId] ?? null;
  const notice = NOTICE[txt(d.booking_rules?.notice)] ?? 0;
  const window = WINDOW[txt(d.booking_rules?.window)] ?? 731;
  const first = iso(at(todayUk()) + notice * DAY), last = iso(at(todayUk()) + window * DAY);
  const out: { day: string; free: boolean; price: number | null; min: number | null; noIn?: boolean; noOut?: boolean }[] = [];
  for (let t = at(start); t < at(end); t += DAY) {
    const day = iso(t);
    const o = byDay.get(day);
    out.push({ day, free: !taken.has(day) && day >= first && day <= last, price: nightPrice(d, day, o?.price, dyn?.[day]), min: o?.min_stay ?? null,
      ...(o?.no_checkin ? { noIn: true } : {}), ...(o?.no_checkout ? { noOut: true } : {}) });
  }
  return { days: out, currency: txt(d.base?.currency) || "GBP", minStay: num(d.general?.min_stay) ?? 1, maxStay: num(d.general?.max_stay), sleeps: num(d.essentials?.sleeps) };
}

function nightPrice(d: ProfileData, day: string, override?: string | null, dynamic?: number) {
  if (typeof dynamic === "number" && dynamic > 0) return withMarkup(dynamic, d);
  if (override !== undefined && override !== null) return withMarkup(Number(override), d);
  const dow = new Date(at(day)).getUTCDay();
  const weekend = num(d.base?.weekend), nightly = num(d.base?.nightly);
  const p = (dow === 5 || dow === 6) && weekend && weekend > 0 ? weekend : nightly && nightly > 0 ? nightly : null;
  return p === null ? null : withMarkup(p, d);
}

export type Quote = { nights: number; currency: string; lines: { label: string; amount: number }[]; total: number };

/** Checks the dates against the listing's rules and calendar, and works out the price. Throws a plain message if they can't be booked. */
export async function quote(accountId: string, propertyId: string, checkIn: string, checkOut: string, guests: number): Promise<Quote> {
  if (!DATE.test(checkIn) || !DATE.test(checkOut)) bad("Choose your check-in and check-out dates.");
  if (checkOut <= checkIn) bad("Check-out must be after check-in.");
  const nights = Math.round((at(checkOut) - at(checkIn)) / DAY);
  if (nights > 400) bad("That stay is too long to book online. Please get in touch.");
  if (!Number.isInteger(guests) || guests < 1) bad("Choose how many guests.");
  const d = await rawProfile(propertyId);
  const sleeps = num(d.essentials?.sleeps);
  if (sleeps && guests > sleeps) bad(`This home sleeps up to ${sleeps}.`);
  const today = todayUk();
  const ahead = Math.round((at(checkIn) - at(today)) / DAY);
  if (ahead < 0) bad("Check-in can't be in the past.");
  const notice = NOTICE[txt(d.booking_rules?.notice)] ?? 0;
  if (ahead < notice) bad(`This home needs at least ${notice} ${notice === 1 ? "day's" : "days'"} notice.`);
  const window = WINDOW[txt(d.booking_rules?.window)] ?? 731;
  if (ahead > window) bad("Those dates aren't open for booking yet.");
  const inDays = Array.isArray(d.booking_rules?.checkin_days) ? d.booking_rules.checkin_days as string[] : [];
  const outDays = Array.isArray(d.booking_rules?.checkout_days) ? d.booking_rules.checkout_days as string[] : [];
  const dayOf = (x: string) => DAY_NAMES[new Date(at(x)).getUTCDay()];
  if (inDays.length && !inDays.includes(dayOf(checkIn))) bad(`Check-in is on ${inDays.join(", ")} only.`);
  if (outDays.length && !outDays.includes(dayOf(checkOut))) bad(`Check-out is on ${outDays.join(", ")} only.`);
  const s = await sdb();
  const over = await s<{ day: string; price: string | null; min_stay: number | null; no_checkin: boolean; no_checkout: boolean }[]>`
    select to_char(day, 'YYYY-MM-DD') as day, price, min_stay, no_checkin, no_checkout from property_days where property_id = ${propertyId} and day >= ${checkIn} and day <= ${checkOut}`;
  const byDay = new Map(over.map((o) => [o.day, o]));
  if (byDay.get(checkIn)?.no_checkin) bad("Check-in isn't possible on that day. Choose another check-in date.");
  if (byDay.get(checkOut)?.no_checkout) bad("Check-out isn't possible on that day. Choose another check-out date.");
  const dyn = (await dynamicPrices(accountId, [propertyId], checkIn, checkOut).catch(() => ({} as Record<string, Record<string, number>>)))[propertyId] ?? null;
  const min = byDay.get(checkIn)?.min_stay ?? num(d.general?.min_stay) ?? 1;
  if (nights < min) bad(`The minimum stay for these dates is ${min} nights.`);
  const max = num(d.general?.max_stay);
  if (max && nights > max) bad(`The longest stay you can book online is ${max} nights. Please get in touch for longer stays.`);
  const taken = await takenNights(accountId, propertyId, checkIn, checkOut, num(d.booking_rules?.prep_days) ?? 0);
  let stay = 0;
  for (let t = at(checkIn); t < at(checkOut); t += DAY) {
    const day = iso(t);
    if (taken.has(day)) bad("Sorry, some of those nights are already booked. Choose other dates.");
    const p = nightPrice(d, day, byDay.get(day)?.price, dyn?.[day]);
    if (p === null) bad("This home doesn't have a price for those dates yet. Please get in touch to book.");
    stay += p;
  }
  const currency = txt(d.base?.currency) || "GBP";
  const avg = round2(stay / nights);
  const lines: Quote["lines"] = [{ label: `${money(avg, txt(d.base?.currency) || "GBP")} × ${nights} ${nights === 1 ? "night" : "nights"}`, amount: round2(stay) }];
  const included = num(d.guests?.included), extra = num(d.guests?.extra_fee);
  if (included && extra && guests > included) lines.push({ label: `Extra guests (${guests - included} × ${nights} nights)`, amount: round2((guests - included) * extra * nights) });
  const base = lines.reduce((a, l) => a + l.amount, 0);
  const disc = d.discounts ?? {};
  const options: [string, number][] = [];
  if (nights >= 28 && num(disc.monthly)) options.push(["Monthly stay discount", disc.monthly]);
  else if (nights >= 7 && num(disc.weekly)) options.push(["Weekly stay discount", disc.weekly]);
  if (num(disc.early) && num(disc.early_days) && ahead >= disc.early_days) options.push(["Early booking discount", disc.early]);
  if (num(disc.last) && num(disc.last_days) !== null && ahead <= disc.last_days) options.push(["Last-minute discount", disc.last]);
  const best = options.sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] > 0) lines.push({ label: `${best[0]} (${best[1]}%)`, amount: -round2(base * best[1] / 100) });
  const f = d.fees ?? {};
  if (num(f.cleaning)) lines.push({ label: "Cleaning fee", amount: f.cleaning });
  if (num(f.linen)) lines.push({ label: "Linen fee", amount: f.linen });
  if (num(f.other) && txt(f.other_name)) lines.push({ label: txt(f.other_name), amount: f.other });
  const tax = num(d.taxes?.city_tax);
  if (tax) lines.push({ label: "Tourist tax", amount: round2(tax * guests * nights) });
  const dep = num(d.deposit?.amount);
  if (dep && dep > 0 && d.deposit?.method !== "Not taken") lines.push({ label: "Damage deposit (refundable)", amount: dep });
  const total = round2(lines.reduce((a, l) => a + l.amount, 0));
  return { nights, currency, lines: lines.filter((l) => l.amount !== 0), total };
}

/* ---------- bookings from the website ---------- */

export type SiteRequest = {
  id: string; property_id: string; ref: string; token: string; status: "request" | "inquiry" | "confirmed" | "declined" | "cancelled";
  check_in: string; check_out: string; guests: number; name: string; email: string; phone: string; message: string;
  total: string | null; currency: string | null; lines: Quote["lines"]; booking_id: string | null; created_at: string;
  details: GuestDetails; agreement: string | null; signed_name: string | null; signature: string | null; signed_at: string | null;
  paid: string; paid_at: string | null; pay_session: string | null; pay_account: string | null; payments: { at: string; amount: number; how: string; ref?: string }[];
};
export type GuestDetails = { address?: string; city?: string; postcode?: string; country?: string; arrival?: string; reason?: string; others?: string; adults?: number; children?: number };
const COLS = `id, property_id, ref, token, status, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out,
  guests, name, email, phone, message, total, currency, lines, booking_id, created_at,
  details, agreement, signed_name, signed_at, paid, paid_at, pay_session, pay_account, payments`;

export async function requestsFor(accountId: string, limit = 50) {
  const s = await sdb();
  return s.unsafe<SiteRequest[]>(`select ${COLS} from site_requests where account_id = $1 order by (status in ('request', 'inquiry')) desc, created_at desc limit ${limit}`, [accountId]);
}
export async function requestByToken(token: string) {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  const s = await sdb();
  const [r] = await s.unsafe<(SiteRequest & { account_id: string })[]>(`select account_id, ${COLS}, signature from site_requests where token = $1`, [token]);
  return r ?? null;
}
export async function requestById(accountId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const s = await sdb();
  const [r] = await s.unsafe<SiteRequest[]>(`select ${COLS} from site_requests where id = $1 and account_id = $2`, [id, accountId]);
  return r ?? null;
}

/** Puts a website booking in the calendar, which blocks the dates on every linked booking site. */
export async function confirmRequest(accountId: string, r: SiteRequest) {
  const q = await quote(accountId, r.property_id, r.check_in, r.check_out, r.guests).catch((e): never => {
    bad(`These dates can't be confirmed: ${(e as Error).message}`);
  });
  // An inquiry may have come in without a price; a request keeps the price the guest was shown.
  if (r.total === null) { r.total = String(q.total); r.currency = q.currency; r.lines = q.lines; }
  const c = await channelDb(accountId);
  const [b] = await c<{ id: string }[]>`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, guest_name, note, total, currency, guests)
    values (${r.property_id}, 'direct', 'manual', ${"site:" + r.id}, ${r.check_in}, ${r.check_out}, 'booking', ${r.name},
      ${`Booked on your website (ref ${r.ref}). ${r.email}${r.phone ? ` · ${r.phone}` : ""}`.slice(0, 500)}, ${r.total}, ${r.currency}, ${r.guests})
    on conflict (property_id, source, external_id) do update set updated_at = now() returning id`;
  const s = await sdb();
  await s`update site_requests set status = 'confirmed', booking_id = ${b.id}, decided_at = now(), total = ${r.total}, currency = ${r.currency}, lines = ${s.json(r.lines as never)} where id = ${r.id}`;
  return b.id;
}

export const newRef = () => randomBytes(3).toString("hex").toUpperCase();
export const newToken = () => randomBytes(16).toString("hex");

/** How the guest pays: the host's bank details and deposit rules from the listing's Payments settings. */
export async function paymentInfo(propertyId: string, total: number, checkIn: string) {
  const d = await rawProfile(propertyId);
  const p = d.payments ?? {};
  const pct = num(p.deposit_pct) ?? 0;
  const days = num(p.balance_days);
  const deposit = pct > 0 && pct < 100 ? round2(total * pct / 100) : null;
  const due = days !== null && deposit !== null ? iso(at(checkIn) - days * DAY) : null;
  return {
    accountName: txt(p.account_name), bank: txt(p.bank), sortCode: txt(p.sort_code), accountNumber: decrypt(txt(p.account_number)) ?? "",
    deposit, balance: deposit !== null ? round2(total - deposit) : null, balanceDue: due && due > todayUk() ? due : null, terms: txt(p.terms),
  };
}

export const colourHex = (v: string) => COLOURS.find((c) => c.v === v)?.hex ?? COLOURS[0].hex;
export const styleOf = (v: string) => STYLES.find((c) => c.v === v) ?? STYLES[1];
export const money = (n: number, cur: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur || "GBP", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
export const siteLogoUrl = (handle: string, v: number) => `/api/site/logo/${handle}?v=${v}`;
