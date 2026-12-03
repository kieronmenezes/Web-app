import { db } from "./db";
import { HttpError } from "./errors";
import { encrypt, decrypt } from "./crypto";
import { newGuestToken, sha256, sameHash } from "./auth";
import { siteOrigin } from "./domains";
import { channelDb } from "./channels";
import { twilio, twilioReady, portalUrl } from "./alerts";
import { e164 } from "./guest-sms";
import { redact } from "./connect-shared";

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
`;

let ready: Promise<unknown> | null = null;
export async function cdb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}
type Sql = Awaited<ReturnType<typeof cdb>>;

export type Profile = { account_id: string; display_name: string; bio: string; cities: string[]; agreed_at: Date; suspended: boolean; created_at: Date };

/** A host's public face: no contact details. */
export async function publicProfiles(s: Sql, ids: string[]) {
  if (!ids.length) return new Map<string, PublicProfile>();
  const rows = await s<PublicProfile[]>`
    select p.account_id, p.display_name, p.bio, p.cities, p.created_at,
      (select round(avg(stars)::numeric, 1)::float from connect_reviews r where r.to_account = p.account_id) as rating,
      (select count(*)::int from connect_reviews r where r.to_account = p.account_id) as reviews,
      (select count(*)::int from connect_offers o where o.account_id = p.account_id and o.status in ('confirmed','completed')) as received,
      (select count(*)::int from connect_listings l where l.account_id = p.account_id and l.status in ('confirmed','completed')) as passed,
      (select count(*)::int from properties x where x.account_id = p.account_id and x.active) as homes,
      (a.is_owner or a.plan_status = any(${["trialing", "active", "past_due"]})) as verified
    from connect_profiles p join accounts a on a.id = p.account_id where p.account_id = any(${ids})`;
  return new Map(rows.map((r) => [r.account_id, r]));
}
export type PublicProfile = { account_id: string; display_name: string; bio: string; cities: string[]; created_at: Date; rating: number | null; reviews: number; received: number; passed: number; homes: number; verified: boolean };
export const stripProfile = (p: PublicProfile | undefined) => p ? { name: p.display_name, bio: p.bio, cities: p.cities, since: p.created_at, rating: p.rating, reviews: p.reviews, transfers: p.received + p.passed, homes: p.homes, verified: p.verified } : null;

export async function myProfile(accountId: string) {
  const s = await cdb();
  const [p] = await s<Profile[]>`select * from connect_profiles where account_id = ${accountId}`;
  return p ?? null;
}
/** Every Host Connect action needs a profile (which means the host agreed to the rules). */
export async function requireProfile(accountId: string) {
  const p = await myProfile(accountId);
  if (!p) throw new HttpError(403, "Join Host Connect first: set up your profile and agree to the rules.");
  if (p.suspended) throw new HttpError(403, "Your Host Connect access is paused. Contact TrustiHost.");
  return p;
}

/** Text a host's admins who get alerts. Never includes the other side's details. */
export async function textHost(accountId: string, body: string) {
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
    prop_type: l.prop_type, needs: l.needs, budget_pence: l.budget_pence, fee_pct: l.fee_pct, reason: l.reason, notes: l.notes, status: l.status, created_at: l.created_at, offers,
  };
}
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
