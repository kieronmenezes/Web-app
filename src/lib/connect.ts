import { db } from "./db";
import { USABLE, stripe } from "./billing";
import { HttpError } from "./errors";
import { encrypt, decrypt } from "./crypto";
import { CONNECT_CUT_PCT } from "./plans";
import { newGuestToken, sha256, sameHash } from "./auth";
import { siteOrigin } from "./domains";
import { channelDb } from "./channels";
import { twilio, twilioReady, portalUrl } from "./alerts";
import { e164 } from "./guest-sms";
import { redact, levelFor, money, dayLabel, POINTS, REVIEW_BLIND_DAYS, type PointReason } from "./connect-shared";

/**
 * Host Connect lives in the shared database (not each host's own), because it is between hosts.
 * What one host can see of another is limited on purpose: a trading name, areas, rating and counts. Never a phone
 * number, email, property name or address. Guest details stay with the host who passes the booking on until the
 * guest confirms the new stay on TrustiHost, and then go only to the host who'll look after them.
 */

const SCHEMA = `
create table if not exists connect_profiles (
  account_id uuid primary key,
  display_name text not null,
  bio text not null default '',
  cities text[] not null default '{}',
  agreed_at timestamptz not null default now(),
  suspended boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists connect_listings (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  account_id uuid not null,
  city text not null,
  area text not null default '',
  check_in date not null,
  check_out date not null,
  adults int not null default 1,
  children int not null default 0,
  bedrooms int not null default 1,
  prop_type text not null default '',
  needs text[] not null default '{}',
  budget_pence int,
  fee_pct int not null default 10,
  reason text not null default 'other',
  notes text not null default '',
  status text not null default 'open',
  accepted_offer uuid,
  guest_first text not null default '',
  guest_phone_enc text,
  token_hash text,
  token_enc text,
  guest_invited_at timestamptz,
  guest_answered_at timestamptz,
  guest_name_enc text,
  guest_email_enc text,
  guest_contact_phone_enc text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists connect_listings_open_idx on connect_listings(status, check_in);
create index if not exists connect_listings_account_idx on connect_listings(account_id, created_at desc);
create table if not exists connect_offers (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references connect_listings(id) on delete cascade,
  account_id uuid not null,
  property_id uuid not null,
  headline text not null,
  location text not null default '',
  description text not null default '',
  prop_type text not null default '',
  bedrooms int not null default 1,
  sleeps int not null default 2,
  amenities text[] not null default '{}',
  price_pence int not null,
  fee_pence int,
  status text not null default 'pending',
  booking_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists connect_offers_one_live on connect_offers(listing_id, account_id) where status in ('pending','accepted','confirmed','completed');
create index if not exists connect_offers_account_idx on connect_offers(account_id, created_at desc);
create table if not exists connect_messages (
  id bigserial primary key,
  offer_id uuid not null references connect_offers(id) on delete cascade,
  from_account uuid not null,
  body text not null,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists connect_messages_offer_idx on connect_messages(offer_id, id);
create table if not exists connect_reviews (
  offer_id uuid not null references connect_offers(id) on delete cascade,
  from_account uuid not null,
  to_account uuid not null,
  stars int not null check (stars between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  primary key (offer_id, from_account)
);
create table if not exists connect_reports (
  id bigserial primary key,
  from_account uuid not null,
  about_account uuid,
  listing_id uuid,
  offer_id uuid,
  text text not null,
  created_at timestamptz not null default now()
);
alter table connect_profiles alter column agreed_at drop not null;
alter table connect_profiles alter column agreed_at drop default;
alter table connect_profiles add column if not exists handle text;
alter table connect_profiles add column if not exists tagline text not null default '';
alter table connect_profiles add column if not exists host_type text not null default '';
alter table connect_profiles add column if not exists photo bytea;
alter table connect_profiles add column if not exists photo_type text;
alter table connect_profiles add column if not exists photo_key text;
update connect_profiles set handle = substr(md5(random()::text || account_id::text), 1, 12) where handle is null;
create unique index if not exists connect_profiles_handle on connect_profiles(handle);
create unique index if not exists connect_profiles_photo on connect_profiles(photo_key);
alter table connect_offers add column if not exists fee_paid_at timestamptz;
alter table connect_listings add column if not exists orig_beds int;
alter table connect_listings add column if not exists orig_baths numeric(3,1);
alter table connect_offers add column if not exists bathrooms numeric(3,1);
alter table connect_listings add column if not exists orig_features text[] not null default '{}';
alter table connect_listings add column if not exists orig_nightly_pence int;
alter table connect_offers add column if not exists fee_session text;
alter table connect_offers add column if not exists guest_paid_at timestamptz;
alter table connect_offers add column if not exists fee_transfer text;
alter table connect_reviews add column if not exists communication int;
alter table connect_reviews add column if not exists accuracy int;
alter table connect_reviews add column if not exists reliability int;
alter table connect_reviews add column if not exists again boolean;
create table if not exists connect_points (
  id bigserial primary key,
  account_id uuid not null,
  points int not null,
  reason text not null,
  ref text not null,
  created_at timestamptz not null default now(),
  unique (account_id, reason, ref)
);
create index if not exists connect_points_account_idx on connect_points(account_id, created_at desc);
`;

let ready: Promise<unknown> | null = null;
export async function cdb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}
type Sql = Awaited<ReturnType<typeof cdb>>;

export type Profile = { account_id: string; handle: string; display_name: string; tagline: string; host_type: string; bio: string; cities: string[]; agreed_at: Date | null; suspended: boolean; created_at: Date; photo_key: string | null };

/** A review can be seen once both hosts have reviewed each other, or after the blind period. */
export const VISIBLE = `(exists (select 1 from connect_reviews r2 where r2.offer_id = r.offer_id and r2.from_account <> r.from_account) or r.created_at < now() - interval '${REVIEW_BLIND_DAYS} days')`;

/** A host's public face: no contact details. */
export async function publicProfiles(s: Sql, ids: string[]) {
  if (!ids.length) return new Map<string, PublicProfile>();
  const rows = await s<PublicProfile[]>`
    select p.account_id, p.handle, p.display_name, p.tagline, p.host_type, p.bio, p.cities, p.created_at, p.photo_key,
      (select round(avg(stars)::numeric, 2)::float from connect_reviews r where r.to_account = p.account_id and ${s.unsafe(VISIBLE)}) as rating,
      (select count(*)::int from connect_reviews r where r.to_account = p.account_id and ${s.unsafe(VISIBLE)}) as reviews,
      (select count(*)::int from connect_offers o where o.account_id = p.account_id and o.status in ('confirmed','completed')) as received,
      (select count(*)::int from connect_listings l where l.account_id = p.account_id and l.status in ('confirmed','completed')) as passed,
      (select count(*)::int from connect_listings l where l.account_id = p.account_id) as listed,
      (select coalesce(sum(points), 0)::int from connect_points x where x.account_id = p.account_id) as points,
      (select count(*)::int from properties x where x.account_id = p.account_id and x.active) as homes,
      (a.is_owner or a.plan_status = any(${USABLE})) as verified
    from connect_profiles p join accounts a on a.id = p.account_id where p.account_id = any(${ids})`;
  return new Map(rows.map((r) => [r.account_id, r]));
}
export type PublicProfile = { account_id: string; handle: string; display_name: string; tagline: string; host_type: string; bio: string; cities: string[]; created_at: Date; photo_key: string | null;
  rating: number | null; reviews: number; received: number; passed: number; listed: number; points: number; homes: number; verified: boolean };
export const photoUrl = (key: string | null | undefined) => key ? `/api/connect/photo/${key}` : null;
export const stripProfile = (p: PublicProfile | undefined) => p ? {
  id: p.handle, name: p.display_name, tagline: p.tagline, type: p.host_type, bio: p.bio, cities: p.cities, since: p.created_at, photo: photoUrl(p.photo_key),
  rating: p.rating, reviews: p.reviews, transfers: p.received + p.passed, passed: p.passed, received: p.received, listed: p.listed, points: p.points, level: levelFor(p.points).name,
  homes: p.homes, verified: p.verified,
} : null;

/** Before a transfer is agreed, the other host is anonymous: their track record shows (rating, reviews, transfers,
 *  level, verified), but not who they are. Name, photo, profile and bio appear once the offer is accepted. */
export const anonProfile = (p: PublicProfile | undefined) => {
  const x = stripProfile(p);
  return x ? { ...x, id: null, name: "Verified host", tagline: "", bio: "", photo: null, cities: [], since: null } : null;
};
export const REVEALED = ["accepted", "confirmed", "completed"];

/** Up to 6 photos of each offered home, straight from that host's own listing. */
export async function homePhotos(propertyIds: string[]) {
  const out = new Map<string, string[]>();
  if (!propertyIds.length) return out;
  const s = await cdb();
  try {
    const rows = await s<{ property_id: string; key: string }[]>`select property_id, key from (
      select property_id, key, row_number() over (partition by property_id order by position, created_at) as n from property_photos where property_id = any(${propertyIds}) and not broken) x where n <= 6 order by n`;
    for (const r of rows) out.set(r.property_id, [...(out.get(r.property_id) ?? []), `/api/property-photo/${r.key}`]);
  } catch { /* no photos table yet */ }
  return out;
}

/** Give a host points once per thing they did (the same listing or transfer never counts twice). */
export async function award(s: Sql, accountId: string, reason: PointReason, ref: string, points: number = POINTS[reason].points) {
  await s`insert into connect_points (account_id, points, reason, ref) values (${accountId}, ${points}, ${reason}, ${ref}) on conflict do nothing`;
}
/** When a confirmed transfer is cancelled, both hosts lose the points it earned them. */
export async function clawBack(s: Sql, listingId: string, offerId: string) {
  const rows = await s<{ account_id: string; points: number; ref: string }[]>`select account_id, points, ref from connect_points where (reason = 'passed' and ref = ${listingId}) or (reason = 'took' and ref = ${offerId})`;
  for (const r of rows) await award(s, r.account_id, "cancelled", r.ref, -r.points);
}

export async function myProfile(accountId: string) {
  const s = await cdb();
  const [p] = await s<Profile[]>`select account_id, handle, display_name, tagline, host_type, bio, cities, agreed_at, suspended, created_at, photo_key from connect_profiles where account_id = ${accountId}`;
  return p ?? null;
}
/** Every Host Connect action needs a profile (which means the host agreed to the rules). */
export async function requireProfile(accountId: string) {
  const p = await myProfile(accountId);
  if (!p || !p.agreed_at) throw new HttpError(403, "Join Host Connect first: set up your profile and agree to the rules.");
  if (p.suspended) throw new HttpError(403, "Your Host Connect access is paused. Contact TrustiHost.");
  // Only verified hosts (an active TrustiHost plan) can see or swap bookings.
  const s = await cdb();
  const [a] = await s<{ ok: boolean }[]>`select (is_owner or plan_status = any(${USABLE})) as ok from accounts where id = ${accountId}`;
  if (!a?.ok) throw new HttpError(403, "Host Connect is for verified hosts. Start or renew your TrustiHost plan to see and pass on bookings.");
  return p;
}

/** Text a host's admins who get alerts. Never includes the other side's details. */
export async function textHost(accountId: string, body: string) {
  // To the phone app and browser first (texts only as a backup, by each person's alert settings).
  try {
    const { send, hostsOf } = await import("./notifications");
    const ids = await hostsOf(accountId);
    if (ids.length) {
      const money = /referral fee|confirmed!/i.test(body);
      await send(accountId, ids, { kind: "host_connect", title: money ? "Cha-ching! Pass the Booking" : "Pass the Booking", body: body.charAt(0).toUpperCase() + body.slice(1), url: "/connect" });
      return;
    }
  } catch (e) { console.error("connect alert", e); }
  if (!twilioReady()) return;
  const s = await db();
  const people = await s<{ phone: string }[]>`select phone from technicians where account_id = ${accountId} and active and is_admin and receive_alerts and not cleaning_only and phone <> ''`;
  const [a] = await s<{ subdomain: string | null }[]>`select subdomain from accounts where id = ${accountId}`;
  for (const p of people) {
    try { await twilio("Messages", { To: p.phone, Body: `TrustiHost Host Connect: ${body}\n${portalUrl("/connect", a?.subdomain ?? null)}`.slice(0, 600) }); }
    catch (e) { console.error("connect text failed", e); }
  }
}

export function clean(text: string) { return redact(text).text; }

/** Short, readable reference like HC-7K2M. */
export async function newRef(s: Sql) {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  for (let i = 0; i < 8; i++) {
    const ref = "HC-" + Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
    if (!(await s`select 1 from connect_listings where ref = ${ref}`).length) return ref;
  }
  throw new HttpError(500, "Couldn't make a reference. Try again.");
}

/** Which of a host's homes are free for some dates (no booking or block overlapping). */
export async function freeHomes(accountId: string, ranges: { id: string; check_in: string; check_out: string }[]) {
  const s = await db();
  const props = await s<{ id: string; name: string; city: string }[]>`select id, name, city from properties where account_id = ${accountId} and active order by name`;
  const out = new Map<string, { id: string; name: string; city: string; free: boolean }[]>();
  if (!props.length || !ranges.length) return { props, out };
  const t = await channelDb(accountId);
  const busy = await t<{ property_id: string; check_in: string; check_out: string }[]>`
    select property_id, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out from bookings
    where property_id = any(${props.map((p) => p.id)}) and check_out >= ${ranges.reduce((m, r) => (r.check_in < m ? r.check_in : m), ranges[0].check_in)}`;
  for (const r of ranges) {
    out.set(r.id, props.map((p) => ({ ...p, free: !busy.some((b) => b.property_id === p.id && b.check_in < r.check_out && b.check_out > r.check_in) })));
  }
  return { props, out };
}
export const sameCity = (a: string, b: string) => { const x = a.trim().toLowerCase(), y = b.trim().toLowerCase(); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

/* ---------------- guest link ---------------- */

export async function makeGuestLink(s: Sql, listingId: string, accountId: string) {
  const { token, hash } = newGuestToken();
  await s`update connect_listings set token_hash = ${hash}, token_enc = ${encrypt(token)} where id = ${listingId}`;
  return guestUrl(accountId, listingId, token);
}
export async function guestUrl(accountId: string, listingId: string, token: string) {
  const s = await db();
  const [a] = await s<{ subdomain: string | null }[]>`select subdomain from accounts where id = ${accountId}`;
  return `${siteOrigin(a?.subdomain ?? null)}/connect/stay/${listingId}#k=${token}`;
}
export async function currentGuestUrl(l: { id: string; account_id: string; token_enc: string | null }) {
  const t = decrypt(l.token_enc);
  return t ? guestUrl(l.account_id, l.id, t) : null;
}
export async function guestAccess(id: string, token: string | null) {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !token) throw new HttpError(404, "This link isn't valid.");
  const s = await cdb();
  const [l] = await s<Listing[]>`select *, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out from connect_listings where id = ${id}`;
  if (!l?.token_hash || !sameHash(l.token_hash, sha256(token))) throw new HttpError(404, "This link isn't valid.");
  return { s, l };
}

export async function textGuest(phoneRaw: string, body: string) {
  const to = e164(phoneRaw);
  if (!to) throw new HttpError(400, "That doesn't look like a mobile number.");
  if (!twilioReady()) throw new HttpError(400, "Texting isn't set up. Copy the link and send it to the guest yourself.");
  await twilio("Messages", { To: to, Body: body.slice(0, 900) }).catch(() => { throw new HttpError(502, "The text couldn't be sent. Check the number, or copy the link instead."); });
}

export type Listing = {
  id: string; ref: string; account_id: string; city: string; area: string; check_in: string; check_out: string; adults: number; children: number; bedrooms: number;
  prop_type: string; needs: string[]; budget_pence: number | null; fee_pct: number; reason: string; notes: string; status: string; accepted_offer: string | null;
  guest_first: string; guest_phone_enc: string | null; token_hash: string | null; token_enc: string | null; guest_invited_at: Date | null; guest_answered_at: Date | null;
  guest_name_enc: string | null; guest_email_enc: string | null; guest_contact_phone_enc: string | null; created_at: Date; updated_at: Date;
  orig_beds?: number | null; orig_baths?: number | string | null; orig_features?: string[]; orig_nightly_pence?: number | null;
};
export type Offer = {
  id: string; listing_id: string; account_id: string; property_id: string; headline: string; description: string; prop_type: string; bedrooms: number; sleeps: number;
  location: string; amenities: string[]; price_pence: number; fee_pence: number | null; status: string; booking_id: string | null; created_at: Date; updated_at: Date;
};
export const LISTING_COLS = (s: Sql) => s`l.*, to_char(l.check_in, 'YYYY-MM-DD') as check_in, to_char(l.check_out, 'YYYY-MM-DD') as check_out,
  case when l.status = 'open' and l.check_in < current_date then 'expired' else l.status end as status`;

/** What any other host may see of an advert. */
export function publicListing(l: Listing, offers = 0) {
  return {
    id: l.id, ref: l.ref, city: l.city, area: l.area, check_in: l.check_in, check_out: l.check_out, adults: l.adults, children: l.children, bedrooms: l.bedrooms,
    prop_type: l.prop_type, needs: l.needs, budget_pence: l.budget_pence,
    orig: { beds: l.orig_beds ?? null, baths: l.orig_baths == null ? null : Number(l.orig_baths), features: l.orig_features ?? [], nightly_pence: l.orig_nightly_pence ?? null }, fee_pct: l.fee_pct, reason: l.reason, notes: l.notes, status: l.status, created_at: l.created_at, offers,
  };
}
/** The referral fee is paid (or there isn't one): only then does the receiving host get the guest's details. */
export const feeSettled = (o: { fee_pence: number | null; fee_paid_at?: Date | string | null }) => !o.fee_pence || !!o.fee_paid_at;
export const guestDetails = (l: Listing) => ({ name: decrypt(l.guest_name_enc) ?? "", email: decrypt(l.guest_email_enc) ?? "", phone: decrypt(l.guest_contact_phone_enc) ?? "" });

/** Puts a confirmed transfer into the receiving host's calendar, so every booking site gets the dates blocked. */
export async function addToCalendar(o: Offer, l: Listing, guestName: string) {
  const t = await channelDb(o.account_id);
  const [b] = await t<{ id: string }[]>`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, guest_name, guests, total, currency, note)
    values (${o.property_id}, 'direct', 'manual', ${"connect:" + l.ref}, ${l.check_in}, ${l.check_out}, 'booking', ${guestName.slice(0, 120) || null}, ${l.adults + l.children},
      ${o.price_pence / 100}, 'GBP', ${`Host Connect ${l.ref}`})
    on conflict (property_id, source, external_id) do update set check_in = excluded.check_in, check_out = excluded.check_out, guest_name = excluded.guest_name, updated_at = now()
    returning id`;
  return b.id;
}
export async function removeFromCalendar(o: Offer, l: Listing) {
  const t = await channelDb(o.account_id);
  await t`delete from bookings where property_id = ${o.property_id} and source = 'manual' and external_id = ${"connect:" + l.ref}`;
}

/** Give 5-star bonus points for reviews that have just become visible (both hosts reviewed, or the blind period ended). */
export async function settleStars(s: Sql) {
  const rows = await s<{ to_account: string; offer_id: string }[]>`
    select r.to_account, r.offer_id::text from connect_reviews r where r.stars = 5 and ${s.unsafe(VISIBLE)}
      and not exists (select 1 from connect_points p where p.account_id = r.to_account and p.reason = 'five_star' and p.ref = r.offer_id::text)`;
  for (const r of rows) await award(s, r.to_account, "five_star", r.offer_id);
}

/** Reviews a host has received that are visible, newest first, with who wrote them. */
export async function reviewsAbout(s: Sql, accountId: string, limit = 30) {
  const rows = await s<{ offer_id: string; from_account: string; stars: number; communication: number | null; accuracy: number | null; reliability: number | null; again: boolean | null; comment: string; created_at: Date; lister: string; city: string }[]>`
    select r.offer_id, r.from_account, r.stars, r.communication, r.accuracy, r.reliability, r.again, r.comment, r.created_at, l.account_id as lister, l.city
    from connect_reviews r join connect_offers o on o.id = r.offer_id join connect_listings l on l.id = o.listing_id
    where r.to_account = ${accountId} and ${s.unsafe(VISIBLE)} order by r.created_at desc limit ${limit}`;
  const who = await publicProfiles(s, [...new Set(rows.map((r) => r.from_account))]);
  const avg = (k: "communication" | "accuracy" | "reliability") => { const v = rows.map((r) => r[k]).filter((x): x is number => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
  const againVotes = rows.filter((r) => r.again != null);
  return {
    aspects: { communication: avg("communication"), accuracy: avg("accuracy"), reliability: avg("reliability") },
    again: againVotes.length ? Math.round((againVotes.filter((r) => r.again).length / againVotes.length) * 100) : null,
    list: rows.map((r) => {
      const f = who.get(r.from_account);
      return { stars: r.stars, comment: r.comment, again: r.again, date: r.created_at, city: r.city,
        role: r.lister === accountId ? "took a booking from them" : "passed a booking to them",
        from: f ? { name: f.display_name, photo: photoUrl(f.photo_key), id: f.handle } : { name: "A TrustiHost host", photo: null, id: null } };
    }),
  };
}

/* ---------- Referral fees, paid inside TrustiHost ---------- */

/** The passing host's Stripe account for receiving referral fees (the same one used for direct-booking card payments). */
export async function payoutAccount(accountId: string) {
  const m = await db();
  try {
    const [r] = await m<{ stripe_account: string | null; stripe_ready: boolean }[]>`select stripe_account, stripe_ready from booking_sites where account_id = ${accountId}`;
    return r?.stripe_account && r.stripe_ready ? r.stripe_account : null;
  } catch { return null; }
}

/** TrustiHost's share of a referral fee, in pence: 3% on Pro, 1.5% on Complete, nothing for the owner's own account. */
export async function connectCut(passerAccount: string, feePence: number) {
  const s = await cdb();
  const [a] = await s<{ is_owner: boolean; plan_tier: string | null }[]>`select is_owner, plan_tier from accounts where id = ${passerAccount}`;
  if (!a || a.is_owner) return 0;
  return Math.round((feePence * (CONNECT_CUT_PCT[a.plan_tier ?? "pro"] ?? 3)) / 100);
}

/** Checks a referral-fee payment with Stripe and, once paid, unlocks the guest's details and puts their name in the calendar. */
export async function settleFee(o: Offer & { fee_session?: string | null; fee_paid_at?: Date | null; guest_paid_at?: Date | null }, l: Listing): Promise<boolean> {
  // "g:" = the guest pays for the stay through TrustiHost (the referral fee comes off that payment).
  const guestPaid = !!o.fee_session?.startsWith("g:");
  if (guestPaid ? !!o.guest_paid_at : feeSettled(o)) return true;
  if (!o.fee_session) return false;
  const [sessionId, acct] = o.fee_session.replace(/^g:/, "").split("|");
  try {
    const ses = await stripe().checkout.sessions.retrieve(sessionId, {}, acct ? { stripeAccount: acct } : undefined);
    if (ses.payment_status !== "paid") return false;
  } catch (e) { console.warn("referral fee check", (e as Error).message); return false; }
  const s = await cdb();
  await s`update connect_offers set fee_paid_at = coalesce(fee_paid_at, now()), updated_at = now() where id = ${o.id}`;
  if (guestPaid) await s`update connect_offers set guest_paid_at = coalesce(guest_paid_at, now()) where id = ${o.id}`;
  const g = guestDetails(l);
  if (g.name) { const t = await channelDb(o.account_id); await t`update bookings set guest_name = ${g.name.slice(0, 120)}, updated_at = now() where property_id = ${o.property_id} and source = 'manual' and external_id = ${"connect:" + l.ref}`; }
  if (guestPaid) {
    await textHost(o.account_id, `cha-ching! The guest paid ${money(o.price_pence)} for ${l.ref}. It's on its way to your Stripe, and their details are unlocked in Pass the Booking.`);
    await payReferral({ ...o, fee_paid_at: new Date() }, l);
  } else await textHost(l.account_id, `the referral fee for ${l.ref} (${money(o.fee_pence ?? 0)}) has been paid to you.`);
  return true;
}

/**
 * When the guest paid through TrustiHost, the referral fee came off their payment to TrustiHost: send it on to the host
 * who passed the booking (less TrustiHost's share). Safe to call again: Stripe ignores a repeat of the same transfer.
 */
export async function payReferral(o: Offer & { fee_transfer?: string | null }, l: Listing) {
  if (!o.fee_pence || o.fee_transfer) return;
  const dest = await payoutAccount(l.account_id);
  if (!dest) { await textHost(l.account_id, `your ${money(o.fee_pence)} referral fee for ${l.ref} is ready. Connect Stripe in TrustiHost (Settings, then Integrations) to receive it.`); return; }
  const amount = o.fee_pence - await connectCut(l.account_id, o.fee_pence);
  if (amount <= 0) return;
  try {
    const tr = await stripe().transfers.create({ amount, currency: "gbp", destination: dest, description: `Pass the Booking referral fee · ${l.ref}`, metadata: { trustihost_connect_offer: o.id, ref: l.ref } }, { idempotencyKey: `connect-fee-${o.id}` });
    const s = await cdb();
    await s`update connect_offers set fee_transfer = ${tr.id}, updated_at = now() where id = ${o.id}`;
    await textHost(l.account_id, `cha-ching! Your ${money(amount)} referral fee for ${l.ref} has been sent to your Stripe.`);
  } catch (e) { console.warn("referral transfer (will retry)", (e as Error).message); }
}

/** Retries referral fees still waiting to be sent on (e.g. TrustiHost's balance hadn't cleared yet). */
export async function retryReferrals() {
  const s = await cdb();
  const rows = await s<(Offer & { fee_transfer: string | null })[]>`select * from connect_offers where guest_paid_at is not null and fee_pence > 0 and fee_transfer is null and guest_paid_at > now() - interval '60 days' limit 20`;
  for (const o of rows) {
    const [l] = await s<Listing[]>`select ${LISTING_COLS(s)} from connect_listings l where l.id = ${o.listing_id}`;
    if (l) await payReferral(o, l).catch(() => {});
  }
}

/** A card payment for the stay, straight to the new host's Stripe. The referral fee comes off it automatically. */
export async function guestCheckout(o: Offer, l: Listing, back: string) {
  if (!o.price_pence || o.price_pence < 100) return null;
  const acct = await payoutAccount(o.account_id);
  if (!acct) return null;
  const fee = o.fee_pence ?? Math.round((o.price_pence * l.fee_pct) / 100);
  const ses = await stripe().checkout.sessions.create({
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: "gbp", unit_amount: o.price_pence, product_data: { name: `Your stay · ${dayLabel(l.check_in)} to ${dayLabel(l.check_out)}`, description: o.headline?.slice(0, 200) || undefined } } }],
    ...(fee > 0 && fee < o.price_pence ? { payment_intent_data: { application_fee_amount: fee } } : {}),
    success_url: `${back}${back.includes("?") ? "&" : "?"}paid=1`, cancel_url: back,
    metadata: { trustihost_connect_offer: o.id, ref: l.ref, kind: "guest" },
  }, { stripeAccount: acct });
  const s = await cdb();
  await s`update connect_offers set fee_session = ${"g:" + ses.id + "|" + acct}, updated_at = now() where id = ${o.id}`;
  return ses.url;
}
