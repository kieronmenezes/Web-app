import type { Sql } from "postgres";
import { e164, PHONE_HELP } from "./phone";
import { bad } from "./http";
import { tenantDb } from "./tenant";
import { channelDb } from "./channels";
import { inboxDb } from "./inbox";
import { sdb } from "./booking-site";
import { db } from "./db";

/**
 * Guest CRM: one profile per guest, built automatically from their bookings (every channel), booking website
 * bookings and inquiries, and contact details from Repull bookings and the inbox. Hosts add notes, tags and preferences.
 * Guests are matched by email, then phone, then exact name. Stored in the host's own database.
 */

const SCHEMA = `
create table if not exists guests (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  name text not null,
  email text not null default '',
  phone text not null default '',
  name_key text,
  tags text[] not null default '{}',
  preferences text not null default '',
  birthday date,
  marketing boolean not null default false,
  blocked boolean not null default false,
  blocked_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists guests_email_idx on guests(account_id, lower(email)) where email <> '';
create index if not exists guests_phone_idx on guests(account_id, phone) where phone <> '';
create index if not exists guests_name_idx on guests(account_id, name_key);
create table if not exists guest_stays (booking_id uuid primary key, guest_id uuid not null references guests(id) on delete cascade);
create index if not exists guest_stays_guest_idx on guest_stays(guest_id);
-- A saved copy of each stay, so the guest's history (where and when they stayed) stays in the CRM even after the
-- booking site stops sharing it.
alter table guest_stays add column if not exists property_id uuid;
alter table guest_stays add column if not exists channel text;
alter table guest_stays add column if not exists check_in date;
alter table guest_stays add column if not exists check_out date;
alter table guest_stays add column if not exists guests int;
alter table guest_stays add column if not exists total numeric(12,2);
alter table guest_stays add column if not exists currency text;
alter table guest_stays add column if not exists seen_at timestamptz;
create table if not exists guest_requests (request_id uuid primary key, guest_id uuid not null references guests(id) on delete cascade);
create table if not exists guest_notes (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references guests(id) on delete cascade,
  author text not null default '',
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists guest_notes_guest_idx on guest_notes(guest_id, created_at desc);
`;
const ready = new WeakMap<Sql, Promise<void>>();
export async function crmDb(accountId: string): Promise<Sql> {
  const t = await tenantDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

/** The account's homes (id and name). */
async function propsOf(accountId: string) {
  const m = await db();
  return m<{ id: string; name: string }[]>`select id, name from properties where account_id = ${accountId}`;
}

export const TAGS = ["VIP", "Returning", "Family", "Business", "Pets", "Long stay", "Celebration", "Accessibility needs"];

/** Names booking sites use when they hide the guest, which mustn't become guests. */
const PLACEHOLDER = /^(reserved|not available|blocked|airbnb \(not available\)|guest|owner|owner stay|unknown|n\/a|booking|closed|unavailable|-)$/i;
const nameKey = (n: string) => n.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
export const cleanEmail = (e: string | null | undefined) => { const v = (e ?? "").trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : ""; };
export function cleanPhone(p: string | null | undefined) {
  return e164(p) ?? "";
}

type Rec = { name: string; email: string; phone: string; bookingId?: string; requestId?: string };

/** Finds the guest a booking or inquiry belongs to (email, then phone, then name), creating one if needed, and fills in missing details. */
async function attach(t: Sql, accountId: string, r: Rec) {
  const key = nameKey(r.name);
  let [g] = r.email ? await t<{ id: string; email: string; phone: string }[]>`select id, email, phone from guests where account_id = ${accountId} and lower(email) = ${r.email} order by created_at limit 1` : [];
  if (!g && r.phone) [g] = await t<{ id: string; email: string; phone: string }[]>`select id, email, phone from guests where account_id = ${accountId} and phone = ${r.phone} order by created_at limit 1`;
  if (!g && key) [g] = await t<{ id: string; email: string; phone: string }[]>`
    select id, email, phone from guests where account_id = ${accountId} and name_key = ${key} and (${r.email} = '' or email = '' or lower(email) = ${r.email}) order by created_at limit 1`;
  if (!g) [g] = await t<{ id: string; email: string; phone: string }[]>`insert into guests (account_id, name, email, phone, name_key) values (${accountId}, ${r.name.slice(0, 120)}, ${r.email}, ${r.phone}, ${key || null}) returning id, email, phone`;
  else if ((!g.email && r.email) || (!g.phone && r.phone)) await t`update guests set email = case when email = '' then ${r.email} else email end, phone = case when phone = '' then ${r.phone} else phone end, updated_at = now() where id = ${g.id}`;
  if (r.bookingId) await t`insert into guest_stays (booking_id, guest_id) values (${r.bookingId}, ${g.id}) on conflict (booking_id) do nothing`;
  if (r.requestId) await t`insert into guest_requests (request_id, guest_id) values (${r.requestId}, ${g.id}) on conflict (request_id) do nothing`;
  return g.id;
}

/** Brings new bookings and inquiries into the CRM. Only looks at ones not already linked, so it's quick to run on every visit. */
export async function syncGuests(accountId: string) {
  const t = await crmDb(accountId);
  const c = await channelDb(accountId);
  const props = (await propsOf(accountId)).map((p) => p.id);
  if (!props.length) return 0;
  const linked = new Set((await t<{ booking_id: string }[]>`select s.booking_id from guest_stays s join guests g on g.id = s.guest_id where g.account_id = ${accountId}`).map((r) => r.booking_id));
  const books = (await c<{ id: string; source: string; external_id: string; guest_name: string | null; guest_email: string | null; guest_phone: string | null }[]>`
    select id, source, external_id, guest_name, guest_email, guest_phone from bookings where property_id = any(${props}) and kind = 'booking' and guest_name is not null and guest_name <> ''`)
    .filter((b) => !linked.has(b.id) && !PLACEHOLDER.test(b.guest_name!.trim()));
  // Contact details: website and Repull bookings carry them; the inbox sometimes knows them too.
  const s = await sdb();
  const site = new Map((await s<{ id: string; email: string; phone: string; name: string }[]>`select id, email, phone, name from site_requests where account_id = ${accountId}`).map((r) => [r.id, r]));
  let inbox = new Map<string, { email: string | null; phone: string | null }>();
  try {
    const ib = await inboxDb(accountId);
    inbox = new Map((await ib<{ reservation_ref: string; guest_email: string | null; guest_phone: string | null }[]>`
      select reservation_ref, guest_email, guest_phone from inbox_threads where reservation_ref is not null`).map((r) => [r.reservation_ref, { email: r.guest_email, phone: r.guest_phone }]));
  } catch { /* no inbox yet */ }
  let added = 0;
  for (const b of books) {
    const w = b.external_id.startsWith("site:") ? site.get(b.external_id.slice(5)) : undefined;
    const i = b.source === "repull" ? inbox.get(b.external_id) : undefined;
    await attach(t, accountId, { name: b.guest_name!.trim(), email: cleanEmail(w?.email ?? i?.email ?? b.guest_email), phone: cleanPhone(w?.phone ?? i?.phone ?? b.guest_phone), bookingId: b.id, requestId: w ? b.external_id.slice(5) : undefined });
    added++;
  }
  // Website inquiries and requests that didn't become bookings are guests too (people you can follow up).
  const seen = new Set((await t<{ request_id: string }[]>`select r.request_id from guest_requests r join guests g on g.id = r.guest_id where g.account_id = ${accountId}`).map((r) => r.request_id));
  for (const r of site.values()) if (!seen.has(r.id)) { await attach(t, accountId, { name: r.name, email: cleanEmail(r.email), phone: cleanPhone(r.phone), requestId: r.id }); added++; }
  await keepHistory(accountId, t, c, props, site, inbox).catch((e) => console.error("crm: keeping history", e));
  return added;
}

/** A phone number written in a guest's message, if there is one (not dates, prices or booking codes). */
function phoneIn(text: string): string {
  for (const m of text.matchAll(/(?:\+|00)?\d[\d ().-]{8,17}\d/g)) {
    const raw = m[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw) || /\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(raw)) continue; // a date
    const n = cleanPhone(raw);
    if (n && (/^\+(44|353)/.test(n) ? n.length >= 12 : n.length >= 11)) return n;
  }
  return "";
}

/**
 * Saves a copy of every linked stay (where, when, how many, price) and fills in phone numbers and emails the booking
 * sites have shared since, so the guest record keeps them after Airbnb and others hide or delete the details.
 */
async function keepHistory(accountId: string, t: Sql, c: Sql, props: string[], site: Map<string, { email: string; phone: string }>,
  inbox: Map<string, { email: string | null; phone: string | null }>) {
  const links = await t<{ booking_id: string; guest_id: string }[]>`select s.booking_id, s.guest_id from guest_stays s join guests g on g.id = s.guest_id where g.account_id = ${accountId}`;
  if (!links.length) return;
  const rows = await c<{ id: string; property_id: string; channel: string; source: string; external_id: string; check_in: string; check_out: string; guests: number | null; total: string | null; currency: string | null; guest_email: string | null; guest_phone: string | null }[]>`
    select id, property_id, channel, source, external_id, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, guests, total, currency, guest_email, guest_phone
    from bookings where id = any(${links.map((l) => l.booking_id)}) and kind = 'booking' and property_id = any(${props})`;
  if (rows.length) {
    await t`update guest_stays s set property_id = v.property_id::uuid, channel = v.channel, check_in = v.check_in::date, check_out = v.check_out::date,
        guests = v.guests::int, total = v.total::numeric, currency = v.currency, seen_at = now()
      from (select * from unnest(${rows.map((r) => r.id)}::uuid[], ${rows.map((r) => r.property_id)}::text[], ${rows.map((r) => r.channel)}::text[],
        ${rows.map((r) => r.check_in)}::text[], ${rows.map((r) => r.check_out)}::text[], ${rows.map((r) => (r.guests === null ? null : String(r.guests)))}::text[],
        ${rows.map((r) => r.total)}::text[], ${rows.map((r) => r.currency)}::text[]) as x(booking_id, property_id, channel, check_in, check_out, guests, total, currency)) v
      where s.booking_id = v.booking_id`;
  }
  // Contact details that arrived after the guest was first saved.
  const missing = new Set((await t<{ id: string }[]>`select id from guests where account_id = ${accountId} and (phone = '' or email = '')`).map((g) => g.id));
  if (!missing.size) return;
  const byBooking = new Map(rows.map((r) => [r.id, r]));
  const found = new Map<string, { email: string; phone: string }>();
  for (const l of links) {
    if (!missing.has(l.guest_id)) continue;
    const b = byBooking.get(l.booking_id);
    if (!b) continue;
    const w = b.external_id.startsWith("site:") ? site.get(b.external_id.slice(5)) : undefined;
    const i = b.source === "repull" ? inbox.get(b.external_id) : undefined;
    const email = cleanEmail(w?.email ?? b.guest_email ?? i?.email), phone = cleanPhone(w?.phone ?? b.guest_phone ?? i?.phone);
    const f = found.get(l.guest_id) ?? { email: "", phone: "" };
    found.set(l.guest_id, { email: f.email || email, phone: f.phone || phone });
  }
  // Airbnb doesn't share guests' phone numbers with other software outside the US and Canada, but guests often send
  // their number in a message ("my number is 07700 900123"). Take the latest one a guest wrote themselves.
  const needPhone = links.filter((l) => missing.has(l.guest_id) && !found.get(l.guest_id)?.phone);
  const refs = new Map<string, string>();
  for (const l of needPhone) { const b = byBooking.get(l.booking_id); if (b && b.source === "repull") refs.set(b.external_id, l.guest_id); }
  if (refs.size) {
    try {
      const ib = await inboxDb(accountId);
      const msgs = await ib<{ reservation_ref: string; body: string }[]>`
        select t.reservation_ref, m.body from inbox_messages m join inbox_threads t on t.id = m.thread_id
        where t.reservation_ref = any(${[...refs.keys()]}) and m.incoming and m.body ~ '[0-9]{3}' order by m.sent_at desc limit 2000`;
      for (const m of msgs) {
        const gid = refs.get(m.reservation_ref);
        if (!gid || found.get(gid)?.phone) continue;
        const phone = phoneIn(m.body);
        if (phone) found.set(gid, { email: found.get(gid)?.email ?? "", phone });
      }
    } catch { /* no inbox */ }
  }
  for (const [id, f] of found) {
    if (!f.email && !f.phone) continue;
    await t`update guests set email = case when email = '' then ${f.email} else email end, phone = case when phone = '' then ${f.phone} else phone end, updated_at = now()
      where id = ${id} and ((email = '' and ${f.email} <> '') or (phone = '' and ${f.phone} <> ''))`;
  }
}

/* ---------- reading ---------- */

export type Stay = { booking_id: string; property_id: string; property: string; channel: string; check_in: string; check_out: string; guests: number | null; total: number | null; currency: string | null };
export type GuestRow = {
  id: string; name: string; email: string; phone: string; tags: string[]; blocked: boolean; marketing: boolean;
  stays: number; nights: number; spent: number; currency: string; first: string | null; last: string | null; next: string | null; staying: boolean;
  channels: string[]; enquired: number; created_at: string;
  /** Homes they've stayed in (most recent first) and their ids. */
  places: string[]; placeIds: string[];
};

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const nightsOf = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

async function staysFor(accountId: string, t: Sql, guestIds?: string[]) {
  const links = guestIds
    ? await t<{ booking_id: string; guest_id: string }[]>`select booking_id::text, guest_id::text from guest_stays where guest_id = any(${guestIds})`
    : await t<{ booking_id: string; guest_id: string }[]>`select s.booking_id::text, s.guest_id::text from guest_stays s join guests g on g.id = s.guest_id where g.account_id = ${accountId}`;
  if (!links.length) return new Map<string, Stay[]>();
  const c = await channelDb(accountId);
  const rows = await c<{ id: string; property_id: string; channel: string; check_in: string; check_out: string; guests: number | null; total: string | null; currency: string | null }[]>`
    select id, property_id, channel, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, guests, total, currency
    from bookings where id = any(${links.map((l) => l.booking_id)}) and kind = 'booking'`;
  const names = new Map((await propsOf(accountId)).map((p) => [p.id, p.name]));
  const byBooking = new Map<string, (typeof rows)[number]>(rows.map((r) => [r.id, r]));
  // Stays the booking site no longer shares: use the saved copy, if the stay had already finished when it was last seen
  // (one that vanished before it happened was cancelled).
  const gone = links.filter((l) => !byBooking.has(l.booking_id)).map((l) => l.booking_id);
  if (gone.length) {
    const kept = await t<{ booking_id: string; property_id: string; channel: string; check_in: string; check_out: string; guests: number | null; total: string | null; currency: string | null }[]>`
      select booking_id::text, property_id::text, channel, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, guests, total::text, currency
      from guest_stays where booking_id = any(${gone}) and property_id is not null and check_out <= (seen_at at time zone 'Europe/London')::date`;
    for (const k of kept) byBooking.set(k.booking_id, { id: k.booking_id, property_id: k.property_id, channel: k.channel, check_in: k.check_in, check_out: k.check_out, guests: k.guests, total: k.total, currency: k.currency });
  }
  const out = new Map<string, Stay[]>();
  for (const l of links) {
    const b = byBooking.get(l.booking_id);
    if (!b || !names.has(b.property_id)) continue; // cancelled, or another account's
    const list = out.get(l.guest_id) ?? [];
    // The same stay can arrive from two sources (e.g. a calendar link and Repull): count it once.
    if (list.some((x) => x.property_id === b.property_id && x.check_in === b.check_in && x.check_out === b.check_out)) continue;
    list.push({ booking_id: b.id, property_id: b.property_id, property: names.get(b.property_id)!, channel: b.channel, check_in: b.check_in, check_out: b.check_out, guests: b.guests, total: b.total === null ? null : Number(b.total), currency: b.currency });
    out.set(l.guest_id, list);
  }
  for (const l of out.values()) l.sort((a, b) => b.check_in.localeCompare(a.check_in));
  return out;
}

function summarise(g: { id: string; name: string; email: string; phone: string; tags: string[]; blocked: boolean; marketing: boolean; created_at: string }, stays: Stay[], enquired: number): GuestRow {
  const now = today();
  const done = stays.filter((s) => s.check_in <= now);
  const money = stays.filter((s) => s.total !== null);
  const cur = money[0]?.currency || "GBP";
  const future = stays.filter((s) => s.check_in > now).map((s) => s.check_in).sort();
  return {
    ...g, stays: stays.length, nights: stays.reduce((a, s) => a + nightsOf(s.check_in, s.check_out), 0),
    spent: Math.round(money.filter((s) => (s.currency || "GBP") === cur).reduce((a, s) => a + s.total!, 0) * 100) / 100, currency: cur,
    first: stays.length ? stays[stays.length - 1].check_in : null, last: done[0]?.check_in ?? null, next: future[0] ?? null,
    staying: stays.some((s) => s.check_in <= now && s.check_out > now),
    channels: [...new Set(stays.map((s) => s.channel))], enquired, created_at: g.created_at,
    places: [...new Set(stays.map((s) => s.property))], placeIds: [...new Set(stays.map((s) => s.property_id))],
  };
}

export async function guestList(accountId: string) {
  const t = await crmDb(accountId);
  const guests = await t<{ id: string; name: string; email: string; phone: string; tags: string[]; blocked: boolean; marketing: boolean; created_at: string }[]>`
    select id, name, email, phone, tags, blocked, marketing, created_at from guests where account_id = ${accountId} order by created_at`;
  const stays = await staysFor(accountId, t);
  const req = new Map((await t<{ guest_id: string; n: number }[]>`select r.guest_id, count(*)::int as n from guest_requests r join guests g on g.id = r.guest_id where g.account_id = ${accountId} group by r.guest_id`).map((r) => [r.guest_id, r.n]));
  return guests.map((g) => summarise(g, stays.get(g.id) ?? [], req.get(g.id) ?? 0));
}

export async function guestById(accountId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("That guest doesn't exist.", 404);
  const t = await crmDb(accountId);
  const [g] = await t<{ id: string; name: string; email: string; phone: string; tags: string[]; preferences: string; birthday: string | null; marketing: boolean; blocked: boolean; blocked_reason: string; created_at: string }[]>`
    select id, name, email, phone, tags, preferences, to_char(birthday, 'YYYY-MM-DD') as birthday, marketing, blocked, blocked_reason, created_at from guests where id = ${id} and account_id = ${accountId}`;
  if (!g) bad("That guest doesn't exist.", 404);
  const stays = (await staysFor(accountId, t, [id])).get(id) ?? [];
  const notes = await t<{ id: string; author: string; body: string; created_at: string }[]>`select id, author, body, created_at from guest_notes where guest_id = ${id} order by created_at desc`;
  const reqIds = (await t<{ request_id: string }[]>`select request_id from guest_requests where guest_id = ${id}`).map((r) => r.request_id);
  const s = await sdb();
  const requests = reqIds.length ? await s<{ id: string; ref: string; status: string; property_id: string; check_in: string; check_out: string; guests: number; message: string; total: string | null; currency: string | null; created_at: string }[]>`
    select id, ref, status, property_id, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, guests, message, total, currency, created_at
    from site_requests where id = any(${reqIds}) and account_id = ${accountId} order by created_at desc` : [];
  // Problems reported during their stays (same home, while they were there).
  let issues: { id: string; ref: number; title: string; status: string; property_id: string; created_at: string }[] = [];
  if (stays.length || g!.phone) {
    const ti = await tenantDb(accountId);
    const allProps = (await propsOf(accountId)).map((p) => p.id);
    const conds = stays.map((x) => ({ p: x.property_id, a: x.check_in, b: x.check_out }));
    const all = await ti<{ id: string; ref: number; title: string; status: string; property_id: string; created_at: string; day: string; guest_phone: string }[]>`
      select id, ref, title, status, property_id, created_at, to_char(created_at, 'YYYY-MM-DD') as day, guest_phone from issues
      where property_id = any(${allProps}) and (property_id = any(${[...new Set(conds.map((c) => c.p))]}) or (${g!.phone} <> '' and guest_phone <> '' and right(regexp_replace(guest_phone, '[^0-9]', '', 'g'), 9) = ${g!.phone.slice(-9)}))
      order by created_at desc limit 100`;
    issues = all.filter((i) => conds.some((c) => c.p === i.property_id && i.day >= c.a && i.day <= c.b) || (!!g!.phone && cleanPhone(i.guest_phone) === g!.phone));
  }
  // Their WhatsApp chat, if we have one with this number.
  let whatsapp: string | null = null;
  if (g!.phone) {
    try {
      const { waDb } = await import("./whatsapp");
      const w = await waDb(accountId);
      const [th] = await w<{ id: string }[]>`select id from wa_threads where phone = ${g!.phone}`;
      whatsapp = th?.id ?? null;
    } catch { /* WhatsApp not set up */ }
  }
  const props = new Map((await propsOf(accountId)).map((p) => [p.id, p.name]));
  return {
    guest: g!, summary: summarise(g!, stays, requests.length), stays, notes,
    requests: requests.map((r) => ({ ...r, property: props.get(r.property_id) ?? "" })),
    issues: issues.map((i) => ({ ...i, property: props.get(i.property_id) ?? "" })), whatsapp,
  };
}

/* ---------- changing ---------- */

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function saveGuest(accountId: string, id: string | null, b: Record<string, unknown>) {
  const t = await crmDb(accountId);
  const name = clip(b.name, 120);
  if (!name) bad("Enter the guest's name.");
  const email = clip(b.email, 160);
  if (email && !cleanEmail(email)) bad("That email address doesn't look right.");
  const phone = clip(b.phone, 30);
  if (phone && !cleanPhone(phone)) bad(PHONE_HELP);
  const birthday = clip(b.birthday, 10);
  if (birthday && !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) bad("Enter the birthday as a date.");
  const tags = Array.isArray(b.tags) ? [...new Set((b.tags as unknown[]).map((x) => clip(x, 30)).filter(Boolean))].slice(0, 12) : [];
  const v = { name, email: cleanEmail(email), phone: cleanPhone(phone), name_key: nameKey(name) || null, tags, preferences: clip(b.preferences, 3000),
    birthday: birthday || null, marketing: b.marketing === true, blocked: b.blocked === true, blocked_reason: b.blocked === true ? clip(b.blocked_reason, 300) : "" };
  if (id) {
    const [g] = await t<{ id: string }[]>`update guests set name = ${v.name}, email = ${v.email}, phone = ${v.phone}, name_key = ${v.name_key}, tags = ${v.tags},
      preferences = ${v.preferences}, birthday = ${v.birthday}, marketing = ${v.marketing}, blocked = ${v.blocked}, blocked_reason = ${v.blocked_reason}, updated_at = now()
      where id = ${id} and account_id = ${accountId} returning id`;
    if (!g) bad("That guest doesn't exist.", 404);
    return id;
  }
  if (v.email && (await t`select 1 from guests where account_id = ${accountId} and lower(email) = ${v.email}`).length) bad("A guest with that email is already in your list.");
  const [g] = await t<{ id: string }[]>`insert into guests (account_id, name, email, phone, name_key, tags, preferences, birthday, marketing, blocked, blocked_reason)
    values (${accountId}, ${v.name}, ${v.email}, ${v.phone}, ${v.name_key}, ${v.tags}, ${v.preferences}, ${v.birthday}, ${v.marketing}, ${v.blocked}, ${v.blocked_reason}) returning id`;
  return g.id;
}

export async function addNote(accountId: string, guestId: string, author: string, body: string) {
  const t = await crmDb(accountId);
  const text = body.trim().slice(0, 3000);
  if (!text) bad("Write a note first.");
  await guestById(accountId, guestId);
  await t`insert into guest_notes (guest_id, author, body) values (${guestId}, ${author}, ${text})`;
}

export async function deleteNote(accountId: string, guestId: string, noteId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(noteId)) bad("That note doesn't exist.", 404);
  await guestById(accountId, guestId);
  const t = await crmDb(accountId);
  await t`delete from guest_notes where id = ${noteId} and guest_id = ${guestId}`;
}

/** Combines two profiles of the same person: stays, inquiries and notes move to `into`, and empty details are filled in. */
export async function mergeGuests(accountId: string, into: string, from: string) {
  if (into === from) bad("Choose a different guest to merge with.");
  const t = await crmDb(accountId);
  const [a] = await t<{ id: string; email: string; phone: string; tags: string[]; preferences: string; birthday: string | null; marketing: boolean; blocked: boolean; blocked_reason: string }[]>`select * from guests where id = ${into} and account_id = ${accountId}`;
  const [b] = await t<{ id: string; email: string; phone: string; tags: string[]; preferences: string; birthday: string | null; marketing: boolean; blocked: boolean; blocked_reason: string }[]>`select * from guests where id = ${from} and account_id = ${accountId}`;
  if (!a || !b) bad("That guest doesn't exist.", 404);
  await t.begin(async (tx) => {
    await tx`update guest_stays set guest_id = ${into} where guest_id = ${from}`;
    await tx`update guest_requests set guest_id = ${into} where guest_id = ${from}`;
    await tx`update guest_notes set guest_id = ${into} where guest_id = ${from}`;
    await tx`update guests set email = ${a!.email || b!.email}, phone = ${a!.phone || b!.phone}, tags = ${[...new Set([...a!.tags, ...b!.tags])]},
      preferences = ${[a!.preferences, b!.preferences].filter(Boolean).join("\n\n").slice(0, 3000)}, birthday = ${a!.birthday ?? b!.birthday},
      marketing = ${a!.marketing || b!.marketing}, blocked = ${a!.blocked || b!.blocked}, blocked_reason = ${a!.blocked_reason || b!.blocked_reason}, updated_at = now() where id = ${into}`;
    await tx`delete from guests where id = ${from}`;
  });
}

/** Moves one stay off a profile onto a new profile of its own (when two different people were matched by name). */
export async function separateStay(accountId: string, guestId: string, bookingId: string) {
  const t = await crmDb(accountId);
  await guestById(accountId, guestId);
  const [link] = await t<{ booking_id: string }[]>`select booking_id from guest_stays where booking_id = ${bookingId} and guest_id = ${guestId}`;
  if (!link) bad("That stay isn't on this guest.", 404);
  const c = await channelDb(accountId);
  const [b] = await c<{ guest_name: string | null }[]>`select guest_name from bookings where id = ${bookingId}`;
  // A separated profile isn't matched by name again, so new bookings with the same name keep going to the original.
  const [g] = await t<{ id: string }[]>`insert into guests (account_id, name, name_key) values (${accountId}, ${b?.guest_name || "Guest"}, null) returning id`;
  await t`update guest_stays set guest_id = ${g.id} where booking_id = ${bookingId}`;
  return g.id;
}

export async function deleteGuest(accountId: string, id: string) {
  await guestById(accountId, id);
  const t = await crmDb(accountId);
  const [n] = await t<{ n: number }[]>`select count(*)::int as n from guest_stays where guest_id = ${id}`;
  if (n.n) bad("This guest has stays in your calendar, so they can't be deleted. You can clear their details instead.");
  await t`delete from guests where id = ${id} and account_id = ${accountId}`;
}

/** Whether someone booking on the website is a known guest: returning (past stays) or marked "Do not rebook". */
export async function knownGuest(accountId: string, email: string, phone: string) {
  const e = cleanEmail(email), p = cleanPhone(phone);
  if (!e && !p) return null;
  const t = await crmDb(accountId);
  const [g] = await t<{ id: string; name: string; blocked: boolean; blocked_reason: string; stays: number }[]>`
    select g.id, g.name, g.blocked, g.blocked_reason, (select count(*)::int from guest_stays s where s.guest_id = g.id) as stays
    from guests g where g.account_id = ${accountId} and ((${e} <> '' and lower(g.email) = ${e}) or (${p} <> '' and g.phone = ${p})) order by g.blocked desc, g.created_at limit 1`;
  return g ?? null;
}
