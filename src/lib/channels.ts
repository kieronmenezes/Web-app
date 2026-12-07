import { lookup } from "dns/promises";
import { isIP } from "net";
import { randomBytes } from "crypto";
import { db } from "./db";
import { tenantDb } from "./tenant";
import { HttpError } from "./errors";
import { parseIcal, addDays } from "./ical";

/**
 * Channel Manager: keeps each listing's calendar in sync across booking platforms using the calendar (iCal)
 * links every platform offers, plus full reservations from Hostaway when a host has connected it.
 * Bookings are guest data, so they live in the host's own database.
 */

import { PLATFORMS, SOURCE_COLORS, platform, type PlatformKey } from "./channels-client";
export { PLATFORMS, SOURCE_COLORS, platform, type PlatformKey };

const CHANNEL_SCHEMA = `
create table if not exists calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  channel text not null,
  url text not null,
  last_synced_at timestamptz,
  last_status text,
  last_error text,
  event_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists calendar_feeds_property_idx on calendar_feeds(property_id);
create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  channel text not null,               -- airbnb | booking | vrbo | expedia | google | other | direct | hostaway channel name
  source text not null,                -- ical | hostaway | repull | manual
  feed_id uuid references calendar_feeds(id) on delete cascade,
  external_id text not null,
  check_in date not null,
  check_out date not null,
  kind text not null default 'booking',-- booking | blocked
  guest_name text,
  guests int,
  total numeric(12,2),
  currency text,
  note text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (property_id, source, external_id)
);
create index if not exists bookings_property_dates_idx on bookings(property_id, check_in, check_out);
-- Long stays paid by the month: the monthly rent. The guest pays it on check-in and the same day each month (see lib/instalments).
alter table bookings add column if not exists monthly numeric(12,2);
-- Guest contact details when the booking source shares them (Repull).
alter table bookings add column if not exists guest_email text;
alter table bookings add column if not exists guest_phone text;
-- Dates TrustiHost has sent to each platform, so they're recognised (not re-imported as new bookings) when the platform sends them back.
create table if not exists export_log (
  property_id uuid not null,
  channel text not null,
  check_in date not null,
  check_out date not null,
  last_served_at timestamptz not null default now(),
  primary key (property_id, channel, check_in, check_out)
);
`;

type Sql = Awaited<ReturnType<typeof tenantDb>>;
const ready = new WeakMap<object, Promise<void>>();
/** The host's database, with the channel tables created on first use. */
export async function channelDb(accountId: string): Promise<Sql> {
  const t = await tenantDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(CHANNEL_SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

export async function accountProperties(accountId: string) {
  const s = await db();
  return s<{ id: string; name: string; city: string; active: boolean; hostaway_id: string | null; repull_id: string | null; feed_token: string | null }[]>`
    select id, name, city, active, hostaway_id, repull_id, feed_token from properties where account_id = ${accountId} order by name`;
}

/** The secret token in a property's export links, created on first use. */
export async function feedToken(propertyId: string) {
  const s = await db();
  const [p] = await s<{ feed_token: string | null }[]>`select feed_token from properties where id = ${propertyId}`;
  if (p?.feed_token) return p.feed_token;
  const token = randomBytes(18).toString("base64url");
  await s`update properties set feed_token = ${token} where id = ${propertyId} and feed_token is null`;
  const [again] = await s<{ feed_token: string }[]>`select feed_token from properties where id = ${propertyId}`;
  return again.feed_token;
}

/* ---------- fetching calendar links safely ---------- */

function privateAddress(ip: string) {
  if (isIP(ip) === 6) {
    const l = ip.toLowerCase();
    return l === "::1" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:127.") || l.startsWith("::ffff:10.") || l.startsWith("::ffff:192.168.") || l === "::";
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Checks a calendar link is a public https address (never the app's own network). */
export async function checkFeedUrl(raw: string): Promise<string> {
  let u: URL;
  try { u = new URL(raw.trim().replace(/^webcal:\/\//i, "https://")); } catch { throw new HttpError(400, "That doesn't look like a link. Copy the whole calendar link, starting with https://"); }
  const testing = process.env.ICAL_ALLOW_PRIVATE === "1"; // local testing only
  if (u.protocol === "http:" && !testing) u.protocol = "https:"; // some platforms (e.g. Vrbo) still hand out http:// links; always fetch securely
  if (u.protocol !== "https:" && !(testing && u.protocol === "http:")) throw new HttpError(400, "Calendar links must start with https://");
  if (u.username || u.password) throw new HttpError(400, "That link can't be used.");
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!testing && (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || (isIP(host) && privateAddress(host)))) throw new HttpError(400, "That link can't be used.");
  if (!testing) {
    const addrs = await lookup(host, { all: true }).catch(() => []);
    if (!addrs.length) throw new HttpError(400, "We couldn't reach that address. Check the link.");
    if (addrs.some((a) => privateAddress(a.address))) throw new HttpError(400, "That link can't be used.");
  }
  return u.toString();
}

async function fetchCalendar(url: string): Promise<string> {
  let next = await checkFeedUrl(url);
  let res: Response | null = null;
  for (let hop = 0; hop < 4; hop++) { // follow up to 3 redirects, checking each address
    res = await fetch(next, { redirect: "manual", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "TrustiHost-ChannelManager/1.0", Accept: "text/calendar, */*" } })
      .catch((e) => { throw new Error((e as Error).name === "TimeoutError" ? "The booking site took too long to answer." : "We couldn't reach that calendar link."); });
    if (res.status < 300 || res.status >= 400) break;
    const loc = res.headers.get("location");
    if (!loc || hop === 3) throw new Error("The booking site kept redirecting the calendar link.");
    next = await checkFeedUrl(new URL(loc, next).toString());
  }
  if (!res) throw new Error("We couldn't reach that calendar link.");
  if (!res.ok) throw new Error(res.status === 404 ? "The booking site says this calendar link doesn't exist (it may have been reset)." : `The booking site answered with an error (${res.status}).`);
  const len = Number(res.headers.get("content-length") || 0);
  if (len > 5_000_000) throw new Error("That calendar is too large.");
  const text = await res.text();
  if (text.length > 5_000_000) throw new Error("That calendar is too large.");
  return text;
}

/** Every night of [start, end) is inside dates we recently sent to this platform → it's our own block coming back. */
function isEcho(start: string, end: string, served: { check_in: string; check_out: string }[]) {
  for (let d = start; d < end; d = addDays(d, 1)) if (!served.some((r) => r.check_in <= d && d < r.check_out)) return false;
  return served.length > 0;
}

/**
 * What a calendar entry is. Platforms mostly publish only "unavailable" ranges:
 * - Airbnb: "Reserved" = a booking; "Airbnb (Not available)" = dates blocked on Airbnb.
 * - Booking.com: every entry is "CLOSED - Not available", which is how it shows its own reservations.
 * - Anything matching dates TrustiHost sent to that platform is our own block echoed back.
 */
function classify(channel: string, summary: string, echo: boolean): "booking" | "blocked" | "echo" {
  if (echo) return "echo";
  if (channel === "airbnb") return /reserved/i.test(summary) ? "booking" : "blocked";
  if (/\bblocked\b|owner|maintenance/i.test(summary)) return "blocked";
  return "booking";
}

/** Re-reads one calendar link and replaces its bookings (removing ones that were cancelled). */
export async function syncFeed(accountId: string, feedId: string) {
  const t = await channelDb(accountId);
  const [feed] = await t<{ id: string; property_id: string; channel: string; url: string }[]>`select id, property_id, channel, url from calendar_feeds where id = ${feedId}`;
  if (!feed) return;
  try {
    const events = parseIcal(await fetchCalendar(feed.url));
    const from = addDays(new Date().toISOString().slice(0, 10), -60), to = addDays(new Date().toISOString().slice(0, 10), 730);
    const keep = events.filter((e) => e.end >= from && e.start <= to && e.status !== "CANCELLED");
    const served = await t<{ check_in: string; check_out: string }[]>`
      select to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out from export_log
      where property_id = ${feed.property_id} and channel = ${feed.channel} and last_served_at > now() - interval '3 days'`;
    await t.begin(async (tx) => {
      for (const e of keep) {
        const kind = classify(feed.channel, e.summary, isEcho(e.start, e.end, served));
        const name = /reserved|not available|closed|blocked|unavailable/i.test(e.summary) || !e.summary.trim() ? null : e.summary.replace(/^reserved\s*[-:]\s*/i, "").slice(0, 120) || null;
        await tx`insert into bookings (property_id, channel, source, feed_id, external_id, check_in, check_out, kind, guest_name, note)
          values (${feed.property_id}, ${feed.channel}, 'ical', ${feed.id}, ${feed.id + ":" + e.uid}, ${e.start}, ${e.end}, ${kind}, ${name}, ${e.description.slice(0, 500) || null})
          on conflict (property_id, source, external_id) do update set check_in = excluded.check_in, check_out = excluded.check_out,
            kind = excluded.kind, guest_name = excluded.guest_name, note = excluded.note, updated_at = now()`;
      }
      const ids = keep.map((e) => feed.id + ":" + e.uid);
      await tx`delete from bookings where feed_id = ${feed.id} and not (external_id = any(${ids}))`;
      await tx`update calendar_feeds set last_synced_at = now(), last_status = 'ok', last_error = null, event_count = ${keep.length} where id = ${feed.id}`;
    });
  } catch (e) {
    await t`update calendar_feeds set last_synced_at = now(), last_status = 'error', last_error = ${String((e as Error).message).slice(0, 300)} where id = ${feed.id}`;
  }
}

/** Syncs every calendar link for an account that hasn't been read recently. */
export async function syncAccountFeeds(accountId: string, olderThanMinutes = 25, limit = 50) {
  const t = await channelDb(accountId);
  const props = await accountProperties(accountId);
  if (!props.length) return 0;
  const feeds = await t<{ id: string }[]>`
    select id from calendar_feeds where property_id = any(${props.map((p) => p.id)})
      and (last_synced_at is null or last_synced_at < now() - make_interval(mins => ${olderThanMinutes}))
    order by last_synced_at nulls first limit ${limit}`;
  for (const f of feeds) await syncFeed(accountId, f.id);
  return feeds.length;
}

/** The same stay seen twice (e.g. from Airbnb's calendar link and from Hostaway) is shown once, keeping the fuller record. */
export function dedupe<T extends { property_id: string; channel: string; check_in: string; check_out: string; source: string }>(rows: T[]): T[] {
  const rank = (r: T) => (r.source === "hostaway" || r.source === "repull" ? 0 : r.source === "manual" ? 1 : 2);
  const seen = new Map<string, T>();
  for (const r of [...rows].sort((a, b) => rank(a) - rank(b))) {
    const k = `${r.property_id}|${r.channel}|${r.check_in}|${r.check_out}`;
    if (!seen.has(k)) seen.set(k, r);
  }
  return [...seen.values()];
}

/** Bookings that overlap on the same listing (a double booking). Blocked dates don't count. */
export function findConflicts(rows: { id: string; property_id: string; check_in: string; check_out: string; kind: string; channel: string }[]) {
  const byProp = new Map<string, typeof rows>();
  for (const r of rows) if (r.kind === "booking") byProp.set(r.property_id, [...(byProp.get(r.property_id) ?? []), r]);
  const clash = new Set<string>();
  for (const list of byProp.values()) {
    list.sort((a, b) => a.check_in.localeCompare(b.check_in));
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length && list[j].check_in < list[i].check_out; j++)
        { clash.add(list[i].id); clash.add(list[j].id); }
  }
  return clash;
}

/* ---------- Hostaway reservations (full booking details) ---------- */

const HOSTAWAY_CHANNELS: [RegExp, string][] = [[/airbnb/i, "airbnb"], [/booking/i, "booking"], [/vrbo|homeaway/i, "vrbo"], [/expedia/i, "expedia"], [/google/i, "google"], [/direct|website|manual|owner/i, "direct"]];
const hostawayChannel = (name: string | undefined) => HOSTAWAY_CHANNELS.find(([re]) => re.test(name || ""))?.[1] ?? "other";

export async function importHostawayReservations(accountId: string, token: string) {
  const t = await channelDb(accountId);
  const props = await accountProperties(accountId);
  const byHostaway = new Map(props.filter((p) => p.hostaway_id).map((p) => [String(p.hostaway_id), p.id]));
  if (!byHostaway.size) throw new HttpError(400, "None of your properties came from Hostaway. Sync your listings from Hostaway on the Properties page first.");
  const today = new Date().toISOString().slice(0, 10);
  type R = { id: number | string; listingMapId?: number | string; channelName?: string; guestName?: string; arrivalDate?: string; departureDate?: string; status?: string; numberOfGuests?: number; totalPrice?: number; currency?: string };
  let imported = 0, skipped = 0;
  for (let offset = 0; offset < 5000; offset += 100) {
    const url = `https://api.hostaway.com/v1/reservations?limit=100&offset=${offset}&departureStartDate=${addDays(today, -30)}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, "Cache-control": "no-cache" } });
    if (!res.ok) throw new HttpError(502, `Hostaway reservations request failed (status ${res.status}).`);
    const page = ((await res.json()) as { result?: R[] }).result ?? [];
    for (const r of page) {
      const propertyId = byHostaway.get(String(r.listingMapId));
      const ci = r.arrivalDate?.slice(0, 10), co = r.departureDate?.slice(0, 10);
      if (!propertyId || !ci || !co || co <= ci) { skipped++; continue; }
      const ext = String(r.id);
      if (/cancel|declined|expired|inquiry/i.test(r.status || "")) { await t`delete from bookings where property_id = ${propertyId} and source = 'hostaway' and external_id = ${ext}`; continue; }
      const kind = /owner/i.test(r.status || "") ? "blocked" : "booking";
      await t`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, guest_name, guests, total, currency)
        values (${propertyId}, ${hostawayChannel(r.channelName)}, 'hostaway', ${ext}, ${ci}, ${co}, ${kind}, ${r.guestName?.slice(0, 120) || null}, ${r.numberOfGuests ?? null}, ${r.totalPrice ?? null}, ${r.currency ?? null})
        on conflict (property_id, source, external_id) do update set channel = excluded.channel, check_in = excluded.check_in, check_out = excluded.check_out,
          kind = excluded.kind, guest_name = excluded.guest_name, guests = excluded.guests, total = excluded.total, currency = excluded.currency, updated_at = now()`;
      imported++;
    }
    if (page.length < 100) break;
  }
  return { imported, skipped };
}
