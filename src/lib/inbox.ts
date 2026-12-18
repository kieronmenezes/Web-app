import { HttpError } from "./errors";
import { db } from "./db";
import { channelDb, accountProperties } from "./channels";
import { getAccount, type Account } from "./billing";
import { randomUUID } from "node:crypto";
import { repull, repullChannel, repullConfigured, repullCred, type Cred } from "./repull";
import { hostsOf, send } from "./notifications";
import { aiConfigured, draftGuestReply, toEnglish, translate } from "./ai";
import { rawProfile, replyKnowledge } from "./property-profile-server";
import { guestOrigin } from "./domains";
import { localGuide } from "./local-guide";

/**
 * Unified Inbox: guest conversations from Airbnb, Booking.com, Vrbo and the rest, through Repull, copied into the
 * host's own database so the inbox loads instantly and keeps its history. Replies go back through Repull on the
 * conversation's own channel.
 */

const INBOX_SCHEMA = `
create table if not exists inbox_threads (
  id uuid primary key default gen_random_uuid(),
  source text not null,                 -- repull (older rows: hostaway)
  external_id text not null,
  property_id uuid,
  listing_ref text,
  reservation_ref text,
  guest_name text,
  guest_email text,
  guest_phone text,
  guest_picture text,
  channel text,                         -- airbnb | booking | vrbo | expedia | direct | other
  check_in date,
  check_out date,
  reservation_status text,
  guests int,
  last_message_at timestamptz,
  last_preview text,
  last_incoming boolean,
  messages_synced_at timestamptz,
  seen_at timestamptz,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (source, external_id)
);
alter table inbox_threads add column if not exists detail_v int not null default 0;
alter table inbox_threads add column if not exists offer jsonb;
alter table inbox_threads add column if not exists keep_open boolean not null default false; -- host moved it back to the inbox, so auto-archive leaves it alone
alter table inbox_threads add column if not exists support boolean not null default false;   -- looks like a chat with Airbnb's own team (no listing, no booking, not from a guest)
alter table inbox_threads add column if not exists support_manual boolean;                    -- the host said: this is / isn't Airbnb support
alter table inbox_threads add column if not exists reopened boolean not null default false;  -- the guest wrote again after it was archived (or declined / cancelled): back in the inbox until it's answered
alter table inbox_threads add column if not exists stay_checked_at timestamptz;
alter table inbox_threads add column if not exists pic_checked_at timestamptz;  -- looked once for the guest's photo: don't spend booking-site calls on it every sync
alter table inbox_messages add column if not exists body_en text;            -- English translation (incoming), or the host's English (sent translated)
alter table inbox_messages add column if not exists lang text;               -- the message's language, e.g. zh
alter table inbox_messages add column if not exists tr_done boolean not null default false;
-- AI reply drafts, waiting for the host to approve. One per guest message it answers.
create table if not exists inbox_drafts (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references inbox_threads(id) on delete cascade,
  for_message uuid not null,               -- the guest's latest message when it was drafted
  status text not null default 'working',  -- working | ready | failed | sent | discarded
  body text not null default '',           -- in English
  needs_host boolean not null default false,
  missing jsonb not null default '[]',
  warnings jsonb not null default '[]',
  learned int not null default 0,          -- how many past host replies it learned from
  decided_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (thread_id, for_message)
);
alter table inbox_drafts add column if not exists learned int not null default 0;
-- Instant "thanks, we'll be with you shortly" replies to a guest's first enquiry. One per conversation.
create table if not exists inbox_auto (
  thread_id uuid primary key references inbox_threads(id) on delete cascade,
  ext text,                                 -- the sent message's id, so drafts answer the guest, not this
  status text not null default 'sending',   -- sending | sent | failed
  created_at timestamptz not null default now()
);
-- The check-in message with the property's repair link. One per conversation.
create table if not exists inbox_checkin (
  thread_id uuid primary key references inbox_threads(id) on delete cascade,
  ext text,
  status text not null default 'sending',   -- sending | sent | failed
  tries int not null default 1,
  created_at timestamptz not null default now()
);
create index if not exists inbox_threads_last_idx on inbox_threads(last_message_at desc nulls last);
create table if not exists inbox_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references inbox_threads(id) on delete cascade,
  external_id text not null,
  incoming boolean not null,
  body text not null default '',
  sent_at timestamptz not null,
  comm_type text,                       -- channel | email | sms | whatsapp
  status text,
  sender text,
  attachments jsonb not null default '[]',
  unique (thread_id, external_id)
);
create index if not exists inbox_messages_thread_idx on inbox_messages(thread_id, sent_at);
create table if not exists inbox_sync (
  source text primary key,
  synced_at timestamptz,
  error text
);
`;

type Sql = Awaited<ReturnType<typeof channelDb>>;
const ready = new WeakMap<object, Promise<void>>();
const DETAIL_V = 3; // 3: look harder for the guest's profile photo (only re-reads conversations active in the last 30 days)

export async function inboxDb(accountId: string): Promise<Sql> {
  const t = await channelDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(INBOX_SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

const SRC = "repull";

/** The inbox is on for any host who has connected Repull. */
export const inboxEnabled = (a: Account | null | undefined) => repullConfigured(a);

export async function requireInbox(accountId: string) {
  const a = await getAccount(accountId);
  if (!repullConfigured(a)) throw new HttpError(400, "Connect Airbnb, Booking.com or Vrbo first: open Integrations and press Connect.");
  return a!;
}

/* ---------- Repull ---------- */

type Page<T> = { data?: T[]; pagination?: { nextCursor?: string | null; hasMore?: boolean } };
type Conversation = { id: string | number; platform?: string | null; listingId?: string | number | null; reservationId?: string | number | null; subject?: string | null;
  lastMessageAt?: string | null; lastMessagePreview?: string | null; unreadCount?: number };
type Message = { id: string | number; direction?: "inbound" | "outbound"; status?: string | null; statusReason?: string | null; senderType?: string | null; senderName?: string | null;
  senderAvatar?: string | null; channel?: string | null; body?: string | null; isAutomated?: boolean; sentAt?: string | null;
  attachments?: { url?: string | null; imageUrl?: string | null; type?: string | null; contentType?: string | null; filename?: string | null }[] };
/** A booking's state from Repull, for conversations whose booking isn't in the calendar (requests, cancelled ones). */
type Resv = { status?: string | null; statusDetail?: string | null; checkIn?: string | null; checkOut?: string | null; guestName?: string | null;
  primaryGuest?: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null } | null; occupancy?: { total?: number | null; adults?: number | null; children?: number | null } | null };
/** booking | request | inquiry | cancelled | declined | expired (shown as labels in the inbox). */
function resvStatus(r: Resv): string | null {
  if (r.status === "confirmed" || r.status === "completed") return "confirmed";
  if (r.status === "pending") return "request";
  if (r.status === "cancelled") return r.statusDetail === "request_expired" || r.statusDetail === "request_voided" || r.statusDetail === "hold_voided" ? "expired" : r.statusDetail === "declined" ? "declined" : "cancelled";
  return null;
}
const https = (v?: string | null) => (typeof v === "string" && /^https:\/\//.test(v) ? v.slice(0, 1000) : null);
/** A person's profile photo anywhere in a Repull record: Airbnb's field names vary (avatar, avatarUrl, pictureUrl, photo, profilePicture,
 *  thumbnailUrl…, sometimes nested under guest / sender / user). Skips listing photos and message attachments. */
const PIC_KEY = /(avatar|picture|photo|profile_?pic|thumbnail|image)(_?url)?$/i;
const SKIP_KEY = /^(listing|property|properties|attachments?|media|files?|images|photos|room|unit|host|owner)$/i;
function findPic(o: unknown, depth = 0): string | null {
  if (!o || typeof o !== "object" || depth > 4) return null;
  const rec = o as Record<string, unknown>;
  for (const [k, v] of Object.entries(rec)) if (PIC_KEY.test(k)) { const u = typeof v === "string" ? https(v) : v && typeof v === "object" ? https((v as Record<string, string>).url ?? (v as Record<string, string>).large ?? (v as Record<string, string>).medium ?? null) : null; if (u) return u; }
  for (const [k, v] of Object.entries(rec)) if (v && typeof v === "object" && !Array.isArray(v) && !SKIP_KEY.test(k)) { const u = findPic(v, depth + 1); if (u) return u; }
  return null;
}
type Detail = { guest?: { displayName?: string | null; avatarUrl?: string | null; contacts?: { type?: string; value?: string; isPrimary?: boolean }[] } | null };

function when(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
const clean = (s: string | null | undefined, n = 20000) => (s ?? "").replace(/\r\n/g, "\n").trim().slice(0, n);

const syncing = new Map<string, Promise<SyncResult>>();
export type SyncResult = { threads: number; updated: number; messages: number; failed?: number; failReason?: string };

/**
 * Pulls the most recently active conversations (pages of 100) and the messages of any conversation with new activity.
 * Runs once at a time per account.
 */
const again = new Map<string, Promise<SyncResult>>();
export function syncInbox(accountId: string, pages = 1, full = false): Promise<SyncResult> {
  const running = syncing.get(accountId);
  // A new message can arrive while a check is part-way through (and past its conversation): run once more straight after.
  if (running && !full) {
    const queued = again.get(accountId);
    if (queued) return queued;
    const next = running.catch(() => null).then(() => { again.delete(accountId); return syncInbox(accountId, pages); });
    again.set(accountId, next);
    return next;
  }
  const p = (running ? running.catch(() => null) : Promise.resolve()).then(() => doSync(accountId, pages, full)).finally(() => syncing.delete(accountId));
  syncing.set(accountId, p);
  return p;
}

/** full: "Check all messages" - re-read every conversation with activity in the last 45 days, not just the ones that look new. */
async function doSync(accountId: string, pages: number, full = false): Promise<SyncResult> {
  const a = await requireInbox(accountId);
  const key = (await repullCred(a))!;
  const t = await inboxDb(accountId);
  const syncStarted = Date.now();
  try {
    const props = await accountProperties(accountId);
    const byListing = new Map(props.filter((p) => p.repull_id).map((p) => [String(p.repull_id), p.id]));
    const [prev] = await t<{ synced_at: Date | null }[]>`select synced_at from inbox_sync where source = ${SRC}`;
    const first = !prev?.synced_at;
    let threads = 0, updated = 0, messages = 0, lookups = 0;
    const stale: string[] = [];
    const found = new Set<string>(); // conversations seen for the first time: brought in quietly (no alerts or auto-replies)
    let cursor: string | undefined;
    // Repull doesn't document sorting conversations, so read every page (not just the first): a new conversation can be
    // anywhere in the list. Only conversations with new activity have their messages fetched, so this stays quick.
    const maxPages = Math.max(pages, 40);
    for (let page = 0; page < maxPages; page++) {
      const res = await repull<Page<Conversation>>(key, "GET", "/v1/conversations", { query: { limit: 100, cursor } });
      for (const c of res.data ?? []) {
        threads++;
        const ext = String(c.id);
        const listing = c.listingId != null ? String(c.listingId) : "";
        const resv = c.reservationId != null ? String(c.reservationId) : null;
        // Guest and stay details come from the reservation Repull already gave us (in the bookings table).
        const [b] = resv ? await t<{ guest_name: string | null; guest_email: string | null; guest_phone: string | null; check_in: string; check_out: string; guests: number | null; channel: string }[]>`
          select guest_name, guest_email, guest_phone, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, guests, channel
          from bookings where source = 'repull' and external_id = ${resv} limit 1` : [];
        const last = when(c.lastMessageAt);
        const [row] = await t<{ id: string; last_message_at: Date | null; messages_synced_at: Date | null; guest_name: string | null; detail_v: number; reservation_status: string | null }[]>`
          insert into inbox_threads (source, external_id, property_id, listing_ref, reservation_ref, guest_name, guest_email, guest_phone, channel,
            check_in, check_out, reservation_status, guests, last_message_at, last_preview, support)
          values (${SRC}, ${ext}, ${byListing.get(listing) ?? null}, ${listing || null}, ${resv}, ${clean(b?.guest_name, 120) || null},
            ${b?.guest_email ?? null}, ${b?.guest_phone ?? null}, ${b?.channel ?? repullChannel(c.platform)},
            ${b?.check_in ?? null}, ${b?.check_out ?? null}, ${resv ? (b ? "confirmed" : null) : "inquiry"}, ${b?.guests ?? null}, ${last}, ${clean(c.lastMessagePreview, 300) || null}, ${!listing && !resv})
          on conflict (source, external_id) do update set property_id = coalesce(excluded.property_id, inbox_threads.property_id), listing_ref = excluded.listing_ref,
            reservation_ref = coalesce(excluded.reservation_ref, inbox_threads.reservation_ref),
            guest_name = coalesce(excluded.guest_name, inbox_threads.guest_name), guest_email = coalesce(excluded.guest_email, inbox_threads.guest_email),
            guest_phone = coalesce(excluded.guest_phone, inbox_threads.guest_phone), channel = coalesce(excluded.channel, inbox_threads.channel),
            check_in = coalesce(excluded.check_in, inbox_threads.check_in), check_out = coalesce(excluded.check_out, inbox_threads.check_out),
            reservation_status = case when inbox_threads.reservation_status in ('preapproved', 'offered') and excluded.reservation_status = 'inquiry' then inbox_threads.reservation_status
              else coalesce(excluded.reservation_status, inbox_threads.reservation_status) end, guests = coalesce(excluded.guests, inbox_threads.guests),
            last_message_at = greatest(excluded.last_message_at, inbox_threads.last_message_at),
            support = (excluded.support and inbox_threads.reservation_ref is null) or (inbox_threads.support and excluded.reservation_ref is null)
          returning id, last_message_at, messages_synced_at, guest_name, detail_v, reservation_status`;
        // detail_v < DETAIL_V: synced before guest photos, picture messages and booking type were kept, so read it once more.
        const fresh = (full && (!last || Date.now() - last.getTime() < 45 * 86400_000)) || !row.messages_synced_at || !row.guest_name || row.detail_v < 2 || (row.detail_v < DETAIL_V && !!last && Date.now() - last.getTime() < 30 * 86400_000) || (last && last > row.messages_synced_at);
        // A conversation seen for the first time is read in quietly only if its latest message is old (a backlog);
        // a brand-new enquiry still alerts the host, gets the instant reply and reopens from the archive.
        if (fresh) { stale.push(row.id); updated++; if (!row.messages_synced_at && (!last || Date.now() - last.getTime() > 2 * 3600_000)) found.add(row.id); }
        // Open booking requests are re-checked each time: the guest may have withdrawn, or it may have expired.
        if (resv && !b && (fresh || row.reservation_status === "request") && lookups++ < 60) await reservationInfo(t, key, row.id, resv);
      }
      cursor = res.pagination?.nextCursor ?? undefined;
      if (!res.pagination?.hasMore || !cursor) break;
    }
    // Guests staying now or arriving this week, and conversations active in the last 2 days, are always re-read:
    // the booking site's "last message" time on a conversation can lag, which hid new messages (e.g. a guest mid-stay).
    if (!full) {
      const hot = await t<{ id: string }[]>`select id from inbox_threads where source = ${SRC} and (
          (check_in <= current_date + 7 and check_out >= current_date - 1) or last_message_at > now() - interval '2 days'
          -- the same guest's other conversation at that listing (an expired request before the booking): messages can land there
          or exists (select 1 from inbox_threads b where b.source = ${SRC} and b.id <> inbox_threads.id and b.property_id = inbox_threads.property_id
            and lower(trim(b.guest_name)) = nullif(lower(trim(inbox_threads.guest_name)), '') and b.check_in <= current_date + 7 and b.check_out >= current_date - 1))
        order by last_message_at desc nulls last limit 40`;
      for (const h of hot) if (!stale.includes(h.id)) stale.push(h.id);
    }
    // Fetch messages a few at a time, newest conversations first.
    const order = await t<{ id: string }[]>`select id from inbox_threads where id = any(${stale}) order by last_message_at desc nulls last`;
    const queue = order.map((x) => x.id).slice(0, full ? 600 : 250);
    let failed: Error | null = null, ok = 0, bad = 0;
    const workers = Array.from({ length: 3 }, async () => { for (let id = queue.shift(); id; id = queue.shift()) {
      try { messages += await syncThreadMessages(accountId, id, a, t, !first && !found.has(id)); ok++; } catch (e) { failed ??= e as Error; bad++; console.warn("inbox: one conversation failed", id, (e as Error).message); }
    } });
    await Promise.all(workers);
    if (failed && !ok) throw failed;
    // Enquiries from the last 60 days that still have no dates: look once more (a few each time), after the messages.
    const noDates = await t<{ id: string; external_id: string; reservation_ref: string | null }[]>`
      select id, external_id, reservation_ref from inbox_threads where source = ${SRC} and check_in is null and (stay_checked_at is null or stay_checked_at < '2026-12-16 20:30+00')
        and last_message_at > now() - interval '60 days' and coalesce(reservation_status, 'inquiry') in ('inquiry', 'request', 'preapproved', 'offered')
      order by last_message_at desc limit 5`;
    if (Date.now() - syncStarted < 60_000)
    for (const n of noDates) {
      try { await enquiryStay(t, key, n.id, n, await repull<unknown>(key, "GET", `/v1/conversations/${encodeURIComponent(n.external_id)}`), accountId); } catch { /* try again later */ }
      await t`update inbox_threads set stay_checked_at = now() where id = ${n.id}`;
    }
    await t`insert into inbox_sync (source, synced_at, error) values (${SRC}, now(), null) on conflict (source) do update set synced_at = now(), error = null`;
    return { threads, updated, messages, failed: bad, failReason: failed ? String((failed as Error).message).slice(0, 160) : undefined };
  } catch (e) {
    await t`insert into inbox_sync (source, synced_at, error) values (${SRC}, now(), ${String((e as Error).message).slice(0, 300)})
      on conflict (source) do update set synced_at = now(), error = excluded.error`.catch(() => {});
    void import("./errlog").then(({ logError }) => logError({ accountId, accountName: a.name, source: "server", page: "Background: inbox sync", message: (e as Error)?.message ?? String(e) }));
    throw e;
  }
}

/** For a conversation whose booking isn't in the calendar: is it a request, cancelled, declined...? Also fills in the guest and dates. */
async function reservationInfo(t: Sql, key: Cred, threadId: string, resv: string) {
  try {
    const r = await repull<Resv & { data?: Resv }>(key, "GET", `/v1/reservations/${encodeURIComponent(resv)}`);
    const x: Resv = r?.data ?? r ?? {};
    const g = x.primaryGuest ?? {};
    const name = clean(x.guestName, 120) || clean([g.firstName, g.lastName].filter(Boolean).join(" "), 120) || null;
    const guests = x.occupancy?.total ?? ((x.occupancy?.adults ?? 0) + (x.occupancy?.children ?? 0) || null);
    const day = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
    await t`update inbox_threads set reservation_status = coalesce(${resvStatus(x)}, reservation_status), guest_name = coalesce(guest_name, ${name}),
      guest_email = coalesce(guest_email, ${clean(g.email, 160) || null}), guest_phone = coalesce(guest_phone, ${clean(g.phone, 40) || null}),
      guest_picture = coalesce(guest_picture, ${findPic(g) ?? findPic((x as Record<string, unknown>).guest ?? null)}),
      check_in = coalesce(${day(x.checkIn)}::date, check_in), check_out = coalesce(${day(x.checkOut)}::date, check_out), guests = coalesce(${guests}, guests)
      where id = ${threadId}`;
  } catch (e) { console.warn("booking details for a conversation unavailable", resv, (e as Error).message); }
}

/** Finds the dates, guest count and booking reference anywhere in a Repull record (names vary by booking site). */
function stayIn(o: unknown, depth = 0): { checkIn?: string; checkOut?: string; guests?: number; resv?: string } {
  const out: { checkIn?: string; checkOut?: string; guests?: number; resv?: string } = {};
  if (!o || typeof o !== "object" || depth > 3) return out;
  const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : undefined);
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    const key = k.toLowerCase().replace(/[_-]/g, "");
    if (!out.checkIn && /^(checkin|checkindate|startdate|arrival|arrivaldate|from)$/.test(key)) out.checkIn = day(v);
    else if (!out.checkOut && /^(checkout|checkoutdate|enddate|departure|departuredate|to)$/.test(key)) out.checkOut = day(v);
    else if (out.guests === undefined && /^(guests|numberofguests|guestcount|numguests|occupancy)$/.test(key)) {
      const g = typeof v === "number" ? v : v && typeof v === "object" ? Number((v as Record<string, unknown>).total ?? 0) || (Number((v as Record<string, unknown>).adults ?? 0) + Number((v as Record<string, unknown>).children ?? 0)) : NaN;
      if (g > 0 && g < 100) out.guests = g;
    } else if (!out.resv && /^(reservationid|bookingid|inquiryid|reservationcode)$/.test(key) && (typeof v === "string" || typeof v === "number")) out.resv = String(v);
    else if (v && typeof v === "object") {
      const inner = stayIn(v, depth + 1);
      out.checkIn ??= inner.checkIn; out.checkOut ??= inner.checkOut; out.guests ??= inner.guests; out.resv ??= inner.resv;
    }
  }
  return out;
}

const loggedShape = new Set<string>();
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
/** Stay dates written in text: "20–23 Dec 2026", "Dec 20 - 23, 2026", "20 Dec – 2 Jan", "2026-12-20 to 2026-12-23". */
function datesInText(text: string): [string, string] | null {
  const iso = text.match(/(\d{4}-\d{2}-\d{2})\D{1,12}(\d{4}-\d{2}-\d{2})/);
  if (iso && iso[2] > iso[1]) return [iso[1], iso[2]];
  const m = "(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?";
  const pats: [RegExp, (g: string[]) => [number, number, number, number, number | null]][] = [
    // 20 Dec – 2 Jan 2027 / 20–23 Dec 2026
    [new RegExp(`(\\d{1,2})(?:\\s+${m})?\\s*[–—-]\\s*(\\d{1,2})\\s+${m}(?:,?\\s+(\\d{4}))?`, "i"), (g) => [+g[1], MONTHS[(g[2] ?? g[4]).slice(0, 3).toLowerCase()], +g[3], MONTHS[g[4].slice(0, 3).toLowerCase()], g[5] ? +g[5] : null]],
    // Dec 20 – Jan 2, 2027 / Dec 20 - 23, 2026
    [new RegExp(`${m}\\s+(\\d{1,2})\\s*[–—-]\\s*(?:${m}\\s+)?(\\d{1,2})(?:,?\\s+(\\d{4}))?`, "i"), (g) => [+g[2], MONTHS[g[1].slice(0, 3).toLowerCase()], +g[4], MONTHS[(g[3] ?? g[1]).slice(0, 3).toLowerCase()], g[5] ? +g[5] : null]],
  ];
  for (const [re, pick] of pats) {
    const g = text.match(re);
    if (!g) continue;
    const [d1, m1, d2, m2, y] = pick(g as unknown as string[]);
    if (!m1 || !m2 || d1 > 31 || d2 > 31) continue;
    const now = new Date();
    let y2 = y ?? now.getUTCFullYear();
    let y1 = m1 > m2 ? y2 - 1 : y2;
    if (!y) { const test = Date.UTC(y1, m1 - 1, d1); if (test < Date.now() - 60 * 86400_000) { y1++; y2++; } }
    const a = new Date(Date.UTC(y1, m1 - 1, d1)).toISOString().slice(0, 10), b = new Date(Date.UTC(y2, m2 - 1, d2)).toISOString().slice(0, 10);
    if (b > a) return [a, b];
  }
  return null;
}
/** An enquiry's dates: from Repull's conversation record, or the enquiry's reservation if it has one. */
async function enquiryStay(t: Sql, key: Cred, threadId: string, th: { reservation_ref: string | null }, d: unknown, accountId?: string) {
  const x = stayIn(d);
  // Airbnb enquiries often only carry the dates in the conversation's subject ("Enquiry for 20–23 Dec 2026").
  if (!x.checkIn) {
    const o = (d ?? {}) as Record<string, unknown>;
    const r = datesInText([o.subject, (o.capabilities as Record<string, unknown> | undefined)?.specialOffer, o.lastMessagePreview].map((v) => (typeof v === "string" ? v : v ? JSON.stringify(v) : "")).join(" \n "));
    if (r) { x.checkIn = r[0]; x.checkOut = r[1]; }
  }
  if (x.checkIn && x.checkOut && x.checkOut > x.checkIn) {
    await t`update inbox_threads set check_in = coalesce(check_in, ${x.checkIn}::date), check_out = coalesce(check_out, ${x.checkOut}::date), guests = coalesce(guests, ${x.guests ?? null}),
      reservation_ref = coalesce(reservation_ref, ${x.resv ?? null}) where id = ${threadId}`;
    return;
  }
  const resv = th.reservation_ref ?? x.resv;
  if (resv) {
    if (!th.reservation_ref) await t`update inbox_threads set reservation_ref = ${resv} where id = ${threadId} and reservation_ref is null`;
    await reservationInfo(t, key, threadId, resv);
    return;
  }
  // Not found: note what Repull sent (field names only, no guest details) so the owner can see why.
  const o = (d && typeof d === "object" ? d : {}) as Record<string, unknown>;
  const sub = (k: string) => (o[k] && typeof o[k] === "object" ? `${k}{${Object.keys(o[k] as object).join(",")}}` : null);
  const shape = [`status=${String(o.status ?? "")}`, `reservationId=${o.reservationId == null ? "none" : "set"}`, sub("capabilities"), sub("guest"), sub("airbnbAccess")].filter(Boolean).join("; ");
  if (!loggedShape.has(shape)) {
    loggedShape.add(shape);
    const subject = typeof o.subject === "string" ? o.subject.slice(0, 120) : "(none)";
    void import("./errlog").then(({ logError }) => logError({ accountId, source: "server", page: "Inbox: enquiry without dates", message: `No stay dates in Repull's conversation record. ${shape}. Subject: ${subject}` })).catch(() => {});
  }
}

/** Fetches one conversation's newest messages (up to 200) from Repull. Returns how many were new. `announce` notifies the team of new guest messages. */
export async function syncThreadMessages(accountId: string, threadId: string, a?: Account, t?: Sql, announce = false): Promise<number> {
  a ??= await requireInbox(accountId);
  t ??= await inboxDb(accountId);
  const key = (await repullCred(a))!;
  const [th] = await t<{ external_id: string; guest_name: string | null; guest_picture: string | null; property_id: string | null; check_in: string | null; reservation_ref: string | null; reservation_status: string | null; stay_checked: boolean; pic_checked: boolean }[]>`
    select external_id, guest_name, guest_picture, property_id, check_in::text as check_in, reservation_ref, reservation_status, stay_checked_at is not null as stay_checked, pic_checked_at is not null as pic_checked from inbox_threads where id = ${threadId} and source = ${SRC}`;
  if (!th) return 0;
  const started = new Date();
  const all: Message[] = [];
  let cursor: string | undefined;
  // Up to 1,000 messages: enough for any stay, whichever order Repull returns them in.
  for (let i = 0; i < 10; i++) {
    const page = await repull<Page<Message>>(key, "GET", `/v1/conversations/${encodeURIComponent(th.external_id)}/messages`, { query: { limit: 100, order: "desc", cursor } });
    all.push(...(page.data ?? []));
    // Stop once a page holds messages already saved, but only if Repull really sent newest first: if a page comes
    // oldest first, the saved ones are the old ones and the new messages are still ahead (long stays were missing their latest).
    const ids = (page.data ?? []).map((m) => String(m.id));
    const times = (page.data ?? []).map((m) => when(m.sentAt)?.getTime() ?? 0);
    const newestFirst = times.length < 2 || times[0] >= times[times.length - 1];
    if (ids.length && newestFirst) { const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from inbox_messages where thread_id = ${threadId} and external_id = any(${ids})`; if (n > 0) break; }
    cursor = page.pagination?.nextCursor ?? undefined;
    if (!page.pagination?.hasMore || !cursor) break;
  }
  // A guest's name and picture for conversations without a booking (enquiries), and an enquiry's dates.
  // (Dates are looked for once per conversation here, so a conversation without any doesn't cost extra calls every sync.)
  const lookStay = !th.check_in && !th.stay_checked;
  // A missing photo is looked for once only: many guests have none, and asking every sync used up the booking sites' rate limit.
  const lookPic = !th.guest_picture && !th.pic_checked;
  if (!th.guest_name || lookPic || lookStay) {
    try {
      const d = await repull<Detail>(key, "GET", `/v1/conversations/${encodeURIComponent(th.external_id)}`);
      if (lookStay) {
        await t`update inbox_threads set stay_checked_at = now() where id = ${threadId}`;
        try { await enquiryStay(t, key, threadId, th, d, accountId); } catch (e) { console.warn("enquiry dates", threadId, (e as Error).message); }
      }
      const g = d?.guest as (NonNullable<Detail["guest"]> & { avatar?: string | null }) | null | undefined;
      const contacts = Array.isArray(g?.contacts) ? g.contacts : [];
      const email = contacts.find((c) => c?.type === "email")?.value ?? null, phone = contacts.find((c) => c?.type === "phone")?.value ?? null;
      const guestName = clean(g?.displayName, 120) || all.find((m) => m.direction === "inbound" && m.senderName)?.senderName?.slice(0, 120) || null;
      await t`update inbox_threads set guest_name = coalesce(guest_name, ${guestName}), guest_picture = coalesce(guest_picture, ${https(g?.avatarUrl) ?? https(g?.avatar) ?? findPic(g) ?? findPic((d as Record<string, unknown> | null)?.guest ?? null)}),
        guest_email = coalesce(guest_email, ${email}), guest_phone = coalesce(guest_phone, ${phone}) where id = ${threadId}`;
    } catch (e) { console.warn("repull conversation details unavailable", th.external_id, (e as Error).message); }
  }
  // The guest's profile picture comes with their messages (Repull's conversation record has none).
  const pic = https(all.find((m) => m.direction === "inbound" && m.senderAvatar)?.senderAvatar)
    ?? all.filter((m) => m.direction === "inbound").map((m) => findPic(m)).find(Boolean) ?? null;
  if (pic) await t`update inbox_threads set guest_picture = ${pic} where id = ${threadId} and guest_picture is distinct from ${pic}`;
  // Booked guests: the booking itself often carries the guest's profile photo.
  if (!pic && th.reservation_ref && lookPic) {
    const [now] = await t<{ p: string | null }[]>`select guest_picture as p from inbox_threads where id = ${threadId}`;
    if (!now?.p) try {
      const r = await repull<Record<string, unknown>>(key, "GET", `/v1/reservations/${encodeURIComponent(th.reservation_ref)}`);
      const x = ((r?.data as Record<string, unknown>) ?? r ?? {}) as Record<string, unknown>;
      const rp = findPic(x.primaryGuest ?? null) ?? findPic(x.guest ?? null) ?? findPic(Array.isArray(x.guests) ? x.guests[0] : null);
      if (rp) await t`update inbox_threads set guest_picture = ${rp} where id = ${threadId}`;
    } catch (e) { console.warn("booking photo unavailable", th.reservation_ref, (e as Error).message); }
  }
  if (lookPic) await t`update inbox_threads set pic_checked_at = now() where id = ${threadId}`;
  // Airbnb's own team (support, safety, resolution centre) writing about the account rather than a guest: not a guest enquiry.
  const inbound = all.filter((m) => m.direction === "inbound");
  if (!th.reservation_ref && inbound.length && inbound.every((m) => /support|admin|staff|system|platform|airbnb/i.test(m.senderType ?? "") || SUPPORT_NAME.test(m.senderName ?? "")))
    await t`update inbox_threads set support = true where id = ${threadId} and not support`;
  let added = 0;
  const fresh: string[] = [];
  for (const m of all) {
    const at = when(m.sentAt);
    const body = clean(m.body);
    const files = (m.attachments ?? []).map((x) => ({ url: x.url || x.imageUrl, name: x.filename ?? undefined, type: x.contentType ?? (x.type === "image" ? "image/*" : x.type ?? undefined) }))
      .filter((x) => !!https(x.url));
    if (!at || (!body && !files.length)) continue;
    const incoming = m.direction === "inbound";
    // A reply sent from here was saved straight away (possibly before Repull gave it an id): match it up instead of showing it twice.
    if (!incoming) await t`update inbox_messages set external_id = ${String(m.id)} where id = (
        select id from inbox_messages where thread_id = ${threadId} and not incoming and sender is not null and body = ${body}
          and external_id <> ${String(m.id)} and abs(extract(epoch from sent_at - ${at})) < 900
          and not exists (select 1 from inbox_messages x where x.thread_id = ${threadId} and x.external_id = ${String(m.id)})
        order by sent_at desc limit 1)`;
    const r = await t<{ inserted: boolean }[]>`insert into inbox_messages (thread_id, external_id, incoming, body, sent_at, comm_type, status, attachments)
      values (${threadId}, ${String(m.id)}, ${incoming}, ${body}, ${at}, ${m.channel ?? null}, ${m.status === "failed" ? `failed: ${clean(m.statusReason, 200)}` : m.status ?? null}, ${t.json(files)})
      on conflict (thread_id, external_id) do update set body = excluded.body, status = excluded.status, attachments = excluded.attachments,
        tr_done = inbox_messages.tr_done and inbox_messages.body = excluded.body
      returning (xmax = 0) as inserted`;
    if (r[0]?.inserted) { added++; if (incoming && Date.now() - at.getTime() < 3 * 86400_000) fresh.push(body || "Sent a photo"); }
  }
  await refreshThread(t, threadId, started);
  // A guest who writes again brings an archived (or declined / cancelled) conversation straight back to the inbox.
  if (announce && fresh.length) { const [sp] = await t<{ s: boolean }[]>`select ${t.unsafe(SUPPORT_SQL)} as s from inbox_threads where id = ${threadId}`; if (sp?.s) announce = false; }
  if (announce && fresh.length) await t`update inbox_threads set archived = false, reopened = true where id = ${threadId} and last_incoming`;
  // A guest's first enquiry gets an instant "thanks, we'll be with you shortly" (if the host switched it on)...
  if (announce && fresh.length) await autoFirstReply(accountId, threadId).catch((e) => console.error("auto reply failed", e));
  // AI reply drafts are only written when the host taps "✨ AI reply" (saves AI credit on messages nobody needs a draft for).
  if (announce && fresh.length) {
    const [x] = await t<{ guest_name: string | null; channel: string | null }[]>`select guest_name, channel from inbox_threads where id = ${threadId}`;
    const site = ({ airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia" } as Record<string, string>)[x?.channel ?? ""] ?? "a booking site";
    await send(accountId, await hostsOf(accountId), {
      kind: "guest_message", url: `/inbox?c=${threadId}`, dedupe: `inbox:${threadId}:${all[0]?.id}`,
      title: `${x?.guest_name || "A guest"} on ${site}`, body: fresh[0].slice(0, 160),
    }).catch(() => undefined);
  }
  return added;
}

/** Recomputes a thread's preview from its stored messages. */
async function refreshThread(t: Sql, threadId: string, syncedAt?: Date) {
  await t`update inbox_threads th set
      last_preview = m.body, last_incoming = m.incoming, last_message_at = case when th.last_message_at > now() + interval '10 minutes' then m.sent_at else greatest(th.last_message_at, m.sent_at) end,
      messages_synced_at = coalesce(${syncedAt ?? null}::timestamptz, th.messages_synced_at)
    from (select case when body = '' then 'Photo' else body end as body, incoming, sent_at from inbox_messages where thread_id = ${threadId} and sent_at <= now() + interval '10 minutes' order by sent_at desc limit 1) m
    where th.id = ${threadId}`;
  if (syncedAt) await t`update inbox_threads set messages_synced_at = ${syncedAt}, detail_v = ${DETAIL_V} where id = ${threadId} and (messages_synced_at is distinct from ${syncedAt} or detail_v < ${DETAIL_V})`;
}

type Sent = { id?: string | null; status?: string; contentRewritten?: boolean; deliveredContent?: string | null; channel?: string | null };

/**
 * Sends a reply to the guest through Repull, on the conversation's own channel (Airbnb, Booking.com, Vrbo, ...).
 * Airbnb removes links, emails and phone numbers: when it does, the message stored is what the guest actually received.
 */
export async function sendMessage(accountId: string, threadId: string, body: string, staffName: string, translateTo?: string | null) {
  const a = await requireInbox(accountId);
  const t = await inboxDb(accountId);
  const [th] = await t<{ external_id: string }[]>`select external_id from inbox_threads where id = ${threadId} and source = ${SRC}`;
  if (!th) throw new HttpError(404, "Conversation not found.");
  // Written in English, sent in the guest's language.
  let out = body;
  const lang = translateTo && translateTo !== "en" && /^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(translateTo) ? translateTo.toLowerCase() : null;
  if (lang) {
    const tr = await translate(body, lang, "en");
    if (!tr) throw new HttpError(502, "Couldn't translate your message just now. Try again, or switch translation off to send it in English.");
    out = tr;
  }
  const sent = await repull<Sent>((await repullCred(a))!, "POST", `/v1/conversations/${encodeURIComponent(th.external_id)}/messages`,
    { body: { message: out }, headers: { "Idempotency-Key": randomUUID() } });
  const text = sent?.contentRewritten && sent.deliveredContent ? sent.deliveredContent : out;
  const ext = sent?.id ? String(sent.id) : `local-${Date.now()}`;
  await t`insert into inbox_messages (thread_id, external_id, incoming, body, sent_at, comm_type, status, sender, body_en, lang, tr_done)
    values (${threadId}, ${ext}, false, ${text}, now(), ${sent?.channel ?? null}, ${sent?.status ?? "sent"}, ${staffName}, ${lang ? body : null}, ${lang ?? "en"}, true)
    on conflict (thread_id, external_id) do update set sender = excluded.sender, body = excluded.body, body_en = excluded.body_en, lang = excluded.lang, tr_done = true`;
  // Answered: a declined / cancelled conversation the guest had re-opened goes back to Archived.
  await t`update inbox_threads set seen_at = now(), reopened = false where id = ${threadId}`;
  await refreshThread(t, threadId);
  return { rewritten: !!sent?.contentRewritten, delivered: text, queued: sent?.status === "queued", id: ext };
}

export const DECLINE_REASONS = ["dates_not_available", "not_comfortable", "listing_not_ready", "different_dates_needed", "spam", "other"] as const;
type Answer = { action: "accept" } | { action: "decline"; reason: string; message: string } | { action: "preapprove" };

/** Accept or decline a booking request, or pre-approve an enquiry, on Airbnb / Vrbo. Returns the conversation's new status. */
export async function answerRequest(accountId: string, threadId: string, ans: Answer): Promise<{ status: string }> {
  const a = await requireInbox(accountId);
  const t = await inboxDb(accountId);
  const key = (await repullCred(a))!;
  const [th] = await t<{ external_id: string; reservation_ref: string | null; reservation_status: string | null; channel: string | null }[]>`
    select external_id, reservation_ref, reservation_status, channel from inbox_threads where id = ${threadId} and source = ${SRC}`;
  if (!th) throw new HttpError(404, "Conversation not found.");
  const site = th.channel === "vrbo" ? "Vrbo" : "Airbnb";
  if (th.channel !== "airbnb" && th.channel !== "vrbo") throw new HttpError(400, "Only Airbnb and Vrbo have booking requests and pre-approvals.");
  const headers = { "Idempotency-Key": randomUUID() };
  let next: string;
  try {
    if (ans.action === "preapprove") {
      if (th.reservation_status !== "inquiry") throw new HttpError(409, "Only an enquiry can be pre-approved.");
      await repull(key, "POST", `/v1/conversations/${encodeURIComponent(th.external_id)}/pre-approval`, { body: {}, headers });
      next = "preapproved";
    } else {
      if (th.reservation_status !== "request" || !th.reservation_ref) throw new HttpError(409, "This conversation has no booking request waiting for an answer.");
      const path = `/v1/reservations/${encodeURIComponent(th.reservation_ref)}/${ans.action}`;
      if (ans.action === "accept") {
        await repull(key, "POST", path, { headers });
        next = "confirmed";
      } else {
        const message = clean(ans.message, 600).trim();
        if (!(DECLINE_REASONS as readonly string[]).includes(ans.reason)) throw new HttpError(400, "Please choose a reason.");
        if (th.channel === "vrbo" && ans.reason !== "dates_not_available") throw new HttpError(400, "Vrbo only lets you decline here because the dates aren't available. For other reasons, decline in the Vrbo app.");
        if (!message) throw new HttpError(400, `Please write a short message to the guest. ${site} sends it with the decline.`);
        const max = th.channel === "vrbo" ? 250 : 500;
        if (message.length > max) throw new HttpError(400, `The message can be at most ${max} characters on ${site}.`);
        await repull(key, "POST", path, { body: { reason: ans.reason, message }, headers });
        next = "declined";
      }
    }
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if ((e as HttpError).status === 409 && code) {
      // It changed on the booking site (answered there, withdrawn or expired): show what it is now.
      if (th.reservation_ref) await reservationInfo(t, key, threadId, th.reservation_ref);
      const [now] = await t<{ reservation_status: string | null }[]>`select reservation_status from inbox_threads where id = ${threadId}`;
      const st = now?.reservation_status;
      const msg = /expired/.test(code) || st === "expired" ? `This request has expired on ${site}, so it can't be answered any more.`
        : /already_booked/.test(code) || st === "confirmed" ? `This is already a confirmed booking on ${site}.`
        : st === "declined" ? `This request was already declined on ${site}.`
        : st === "cancelled" ? `The guest withdrew this request on ${site}.`
        : `This was already answered on ${site}. The conversation now shows where it stands.`;
      throw new HttpError(409, msg);
    }
    if ((e as HttpError).status === 422 && /channel_not_supported|pms_write_unsupported/.test(code)) throw new HttpError(422, `This booking can't be answered from TrustiHost. Please answer it in the ${site} app.`);
    throw e;
  }
  await t`update inbox_threads set reservation_status = ${next}, seen_at = now() where id = ${threadId}`;
  console.info(`inbox ${ans.action} done`, threadId);
  return { status: next };
}

/** A special offer as we keep it on the conversation (shown in the inbox). */
export type Offer = { id: string; checkIn: string | null; checkOut: string | null; nights: number | null; guests: number | null; totalPrice: number | null;
  currency: string | null; expiresAt: string | null; sentAt: string; sentBy: string };
type OfferIn = { checkIn: string; checkOut: string; adults: number; children: number; totalPrice?: number; rentalAmount?: number; cleaning?: number; deposit?: number | null; message?: string };
type OfferOut = { id?: string | null; status?: string | null; checkIn?: string | null; checkOut?: string | null; nights?: number | null; guests?: { total?: number | null } | null;
  totalPrice?: number | null; currency?: string | null; expiresAt?: string | null; lines?: { label?: string; value?: string | number }[] };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const money = (v: unknown, what: string, required: boolean) => {
  if (v === undefined || v === null || v === "") { if (required) throw new HttpError(400, `Please enter the ${what}.`); return undefined; }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new HttpError(400, `The ${what} doesn't look right.`);
  return Math.round(n * 100) / 100;
};

/** Checks the offer form and turns it into what Airbnb (one total) or Vrbo (rent + fees) expects. */
function offerBody(channel: string, x: OfferIn) {
  if (!ISO.test(x.checkIn) || !ISO.test(x.checkOut) || isNaN(Date.parse(x.checkIn)) || isNaN(Date.parse(x.checkOut))) throw new HttpError(400, "Please choose the check-in and check-out dates.");
  if (x.checkOut <= x.checkIn) throw new HttpError(400, "Check-out must be after check-in.");
  if (x.checkIn < new Date().toISOString().slice(0, 10)) throw new HttpError(400, "Check-in can't be in the past.");
  const adults = Math.trunc(Number(x.adults)), children = Math.trunc(Number(x.children) || 0);
  if (!(adults >= 1 && adults <= 50) || !(children >= 0 && children <= 50)) throw new HttpError(400, "Please enter how many adults (at least 1) and children.");
  const base = { checkIn: x.checkIn, checkOut: x.checkOut, guests: { adults, children } };
  if (channel === "vrbo") {
    const rent = money(x.rentalAmount, "rent", true)!;
    if (rent <= 0) throw new HttpError(400, "The rent must be more than 0.");
    const cleaning = money(x.cleaning, "cleaning fee", false);
    const deposit = money(x.deposit, "damage deposit", false);
    const message = clean(x.message, 2000);
    return { ...base, rentalAmount: rent, ...(cleaning !== undefined ? { fees: [{ type: "CLEANING", value: cleaning }] } : {}),
      damageDeposit: deposit ?? null, ...(message ? { message } : {}) };
  }
  const total = money(x.totalPrice, "total price", true)!;
  if (total <= 0) throw new HttpError(400, "The total price must be more than 0.");
  return { ...base, totalPrice: total };
}

async function offerThread(accountId: string, threadId: string) {
  const a = await requireInbox(accountId);
  const t = await inboxDb(accountId);
  const [th] = await t<{ external_id: string; reservation_status: string | null; channel: string | null; property_id: string | null; offer: Offer | null }[]>`
    select external_id, reservation_status, channel, property_id, offer from inbox_threads where id = ${threadId} and source = ${SRC}`;
  if (!th) throw new HttpError(404, "Conversation not found.");
  if (th.channel !== "airbnb" && th.channel !== "vrbo") throw new HttpError(400, "Only Airbnb and Vrbo have special offers.");
  return { key: (await repullCred(a))!, t, th, site: th.channel === "vrbo" ? "Vrbo" : "Airbnb" };
}

/** Turns the booking site's refusals into plain words. */
function offerError(e: unknown, site: string): never {
  const code = (e as { code?: string }).code ?? "";
  if (/already_booked|no_longer_open/.test(code)) throw new HttpError(409, `The guest has already booked, so there's no enquiry to send an offer on.`);
  if (/expired/.test(code)) throw new HttpError(409, `This enquiry has expired on ${site}.`);
  if (/channel_not_supported|pms_write_unsupported/.test(code)) throw new HttpError(422, `Special offers for this conversation can't be sent from TrustiHost. Please use the ${site} app.`);
  if ((e as HttpError).status === 422) throw new HttpError(422, `${site} didn't accept the offer: ${(e as Error).message}`);
  throw e;
}

/** The currency the guest is charged in on this listing, from its most recent booking on the same site (Airbnb doesn't say on the offer). */
export async function offerCurrency(t: Sql, propertyId: string | null, channel: string | null): Promise<string | null> {
  if (!propertyId) return null;
  const [b] = await t<{ currency: string }[]>`select currency from bookings where property_id = ${propertyId} and currency is not null
    order by (channel = ${channel ?? ""}) desc, check_in desc limit 1`;
  return b?.currency ?? null;
}

/** Vrbo only: what the guest would pay (with Vrbo's taxes and fees), without sending anything. */
export async function previewOffer(accountId: string, threadId: string, x: OfferIn) {
  const { key, th, site } = await offerThread(accountId, threadId);
  if (th.channel !== "vrbo") throw new HttpError(400, "Airbnb charges the guest exactly the total you enter.");
  const body = offerBody(th.channel, x);
  try {
    const r = await repull<OfferOut>(key, "POST", `/v1/conversations/${encodeURIComponent(th.external_id)}/special-offers/preview`, { body });
    return { totalPrice: r?.totalPrice ?? null, currency: r?.currency ?? null, lines: (r?.lines ?? []).slice(0, 20).map((l) => ({ label: String(l.label ?? ""), value: String(l.value ?? "") })) };
  } catch (e) { offerError(e, site); }
}

/** Sends the guest a special offer on Airbnb / Vrbo. */
export async function sendOffer(accountId: string, threadId: string, x: OfferIn, staffName: string): Promise<Offer> {
  const { key, t, th, site } = await offerThread(accountId, threadId);
  if (!["inquiry", "preapproved", "offered"].includes(th.reservation_status ?? "")) throw new HttpError(409, "Special offers can only be sent on an enquiry.");
  const body = offerBody(th.channel!, x);
  let r: OfferOut;
  try {
    r = await repull<OfferOut>(key, "POST", `/v1/conversations/${encodeURIComponent(th.external_id)}/special-offers`, { body, headers: { "Idempotency-Key": randomUUID() } });
  } catch (e) { offerError(e, site); }
  const nights = Math.round((Date.parse(x.checkOut) - Date.parse(x.checkIn)) / 86400000);
  const offer: Offer = {
    id: String(r?.id ?? (th.channel === "vrbo" ? "current" : "")), checkIn: r?.checkIn ?? x.checkIn, checkOut: r?.checkOut ?? x.checkOut, nights: r?.nights ?? nights,
    guests: r?.guests?.total ?? (body.guests.adults + body.guests.children), totalPrice: r?.totalPrice ?? ("totalPrice" in body ? body.totalPrice : null),
    currency: r?.currency ?? (await offerCurrency(t, th.property_id, th.channel)), expiresAt: r?.expiresAt ?? null, sentAt: new Date().toISOString(), sentBy: staffName,
  };
  await t`update inbox_threads set reservation_status = 'offered', offer = ${t.json(offer as never)}, seen_at = now() where id = ${threadId}`;
  console.info("inbox special offer sent", threadId);
  return offer;
}

/** Withdraws the special offer, if the guest hasn't booked it yet. */
export async function withdrawOffer(accountId: string, threadId: string) {
  const { key, t, th, site } = await offerThread(accountId, threadId);
  if (th.reservation_status !== "offered" || !th.offer?.id) throw new HttpError(409, "There's no special offer to withdraw on this conversation.");
  try {
    await repull(key, "DELETE", `/v1/conversations/${encodeURIComponent(th.external_id)}/special-offers/${encodeURIComponent(th.offer.id)}`, { headers: { "Idempotency-Key": randomUUID() } });
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (/no_longer_open|already_booked/.test(code)) throw new HttpError(409, `The guest has already booked this offer, so it can't be withdrawn. To undo it, cancel the booking on ${site}.`);
    // Already gone on the site (expired or withdrawn there): treat as withdrawn.
    if (/not_found|expired|voided|withdrawn/.test(code)) { /* fall through */ } else offerError(e, site);
  }
  await t`update inbox_threads set reservation_status = 'inquiry', offer = null where id = ${threadId}`;
  console.info("inbox special offer withdrawn", threadId);
  return { status: "inquiry" };
}

/* ---------- booking sites ---------- */

/** The booking sites the inbox is split into. Anything else (Expedia, Google, Plum Guide...) is "other". */
export const SITES = ["airbnb", "booking", "vrbo", "direct", "other"] as const;
export type Site = (typeof SITES)[number];
export const isSite = (v: unknown): v is Site => typeof v === "string" && (SITES as readonly string[]).includes(v);
/** SQL for a conversation's site, matching the groups above. */
export const SITE_SQL = `case when channel in ('airbnb', 'booking', 'vrbo', 'direct') then channel else 'other' end`;

/** How many conversations each site has, and how many are unread (archived ones left out). */
/** Auto-archiving is switched off: conversations only go to Archived when the host taps Archive.
 * (Declined, cancelled and expired ones stay in the inbox until then, so nothing goes missing.) */
export async function autoArchiveOn(_accountId: string) {
  return false;
}

/** Booking statuses that are over: with auto-archive on, these conversations always live in Archived. */
export const CLOSED_STATUSES = ["declined", "cancelled", "expired"];

/**
 * SQL for "this conversation counts as archived": archived by hand, or (with auto-archive on) the booking was declined,
 * cancelled or expired. If the guest writes again it comes back to the inbox (reopened) until the host replies or archives it.
 * One the host moved back to the inbox by hand (keep_open) stays there until they archive it.
 */
export const ARCHIVED_SQL = (auto: boolean) => auto
  ? `(archived or (reservation_status in ('declined','cancelled','expired') and not reopened and not keep_open))`
  : `archived`;

/** Names Airbnb (and the other sites) use for their own staff, not guests. */
export const SUPPORT_NAME = /^\s*(airbnb|booking\.com|vrbo|expedia)\b|\b(community support|customer (support|service)|support team|safety team|resolution cent(er|re)|aircover)\b/i;
/** SQL for "this is a conversation with Airbnb's own team" (the host's say wins over the guess). */
export const SUPPORT_SQL = `coalesce(support_manual, support or coalesce(guest_name, '') ~* '^\\s*(airbnb|booking\\.com|vrbo|expedia)( |$)|community support|customer (support|service)|support team|safety team|resolution cent(er|re)|aircover')`;

/** "Waiting for a reply": the guest wrote last, nobody has opened it, and it was in the last 14 days.
 *  Older ones aren't counted in the red badges (they're still in the list), so the number means "needs you now". */
export const NEEDS_REPLY_SQL = `(last_incoming and (seen_at is null or seen_at < last_message_at) and last_message_at > now() - interval '14 days')`;

export async function siteCounts(accountId: string) {
  const t = await inboxDb(accountId);
  const arch = ARCHIVED_SQL(await autoArchiveOn(accountId));
  const rows = await t<{ site: Site; total: number; unread: number }[]>`
    select ${t.unsafe(SITE_SQL)} as site, count(*)::int as total,
      count(*) filter (where ${t.unsafe(NEEDS_REPLY_SQL)})::int as unread
    from inbox_threads where source = 'repull' and not ${t.unsafe(arch)} and not ${t.unsafe(SUPPORT_SQL)} and last_message_at is not null group by 1`;
  const out = Object.fromEntries(SITES.map((k) => [k, { total: 0, unread: 0 }])) as Record<Site, { total: number; unread: number }>;
  for (const r of rows) out[r.site] = { total: r.total, unread: r.unread };
  return out;
}

/* ---------- translating guest messages into English ---------- */

// Plain English that clearly needs no translation (saves an AI call for most messages).
const EN_WORDS = /\b(the|and|you|your|is|are|to|we|i|hi|hello|thanks|thank|please|for|check|what|when|can|will|would|have|our|stay|room)\b/gi;
const looksEnglish = (s: string) => /^[\x00-\x7F\u2018\u2019\u201C\u201D\u2013\u2014\u00A3\u20AC\s]*$/.test(s) && (s.match(EN_WORDS)?.length ?? 0) >= Math.min(2, Math.ceil(s.split(/\s+/).length / 4));

/**
 * Adds an English translation to the guest's messages in a conversation (the newest 25 not yet checked). Each message is
 * only checked once. Returns quietly if the AI isn't set up or is slow; the next look picks up the rest.
 */
export async function translateThread(accountId: string, threadId: string) {
  const t = await inboxDb(accountId);
  const rows = await t<{ id: string; body: string }[]>`
    select id, body from inbox_messages where thread_id = ${threadId} and incoming and not tr_done and body <> '' order by sent_at desc limit 25`;
  if (!rows.length) return;
  const easy = rows.filter((r) => looksEnglish(r.body));
  if (easy.length) await t`update inbox_messages set lang = 'en', body_en = null, tr_done = true where id in ${t(easy.map((r) => r.id))}`;
  const rest = rows.filter((r) => !easy.includes(r));
  if (!rest.length || !aiConfigured()) return;
  const out = await toEnglish(rest.map((r) => r.body));
  if (!out) return;
  for (const [i, r] of rest.entries()) {
    const o = out[i];
    if (!o) continue;
    await t`update inbox_messages set lang = ${o.lang}, body_en = ${o.lang === "en" ? null : o.english || null}, tr_done = true where id = ${r.id}`;
  }
}

/** The language the guest writes in (from their latest message we know the language of), or null for English or unknown. */
export async function guestLanguage(accountId: string, threadId: string): Promise<string | null> {
  const t = await inboxDb(accountId);
  const [m] = await t<{ lang: string }[]>`select lang from inbox_messages where thread_id = ${threadId} and incoming and lang is not null order by sent_at desc limit 1`;
  return m && m.lang !== "en" ? m.lang : null;
}

/* ---------- AI reply drafts (the host approves every one) ---------- */

const SITE_NAME: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia", direct: "the host's booking website" };
const STATUS_TEXT: Record<string, string> = {
  inquiry: "Enquiry (not booked yet)", request: "Booking request waiting for the host (not booked yet)", preapproved: "Pre-approved enquiry (not booked yet)",
  offered: "Special offer sent (not booked yet)", confirmed: "Confirmed booking", cancelled: "Cancelled booking", declined: "Request declined", expired: "Request expired",
};
const BOOKED = new Set(["confirmed"]);

/** AI drafts are on unless the host switched them off. */
export async function draftsOn(accountId: string) {
  const a = await getAccount(accountId);
  return aiConfigured() && (a as (Account & { ai_drafts?: boolean }) | null)?.ai_drafts !== false;
}

/**
 * Drafts a reply to the guest's latest message, if the conversation is waiting on the host and has no draft for that
 * message yet (or `again` asks for a fresh one). Returns the draft's id, or null when there's nothing to draft.
 */
export async function makeDraft(accountId: string, threadId: string, again = false): Promise<string | null> {
  if (!(await draftsOn(accountId))) return null;
  const t = await inboxDb(accountId);
  const [last] = await t<{ id: string; incoming: boolean; sent_at: Date }[]>`
    select id, incoming, sent_at from inbox_messages m where thread_id = ${threadId} and not exists (select 1 from inbox_auto x where x.thread_id = ${threadId} and x.ext = m.external_id) order by sent_at desc, external_id desc limit 1`;
  if (!last?.incoming || Date.now() - last.sent_at.getTime() > 14 * 86400_000) return null; // the host already replied, or it's old
  const claimed = again
    ? await t<{ id: string }[]>`update inbox_drafts set status = 'working', updated_at = now() where thread_id = ${threadId} and for_message = ${last.id} and status <> 'sent' returning id`
    : await t<{ id: string }[]>`insert into inbox_drafts (thread_id, for_message) values (${threadId}, ${last.id}) on conflict do nothing returning id`;
  const id = claimed[0]?.id;
  if (!id) return null; // already drafted (or being drafted)
  try {
    await translateThread(accountId, threadId).catch(() => undefined);
    const [th] = await t<{ guest_name: string | null; channel: string | null; property_id: string | null; check_in: string | null; check_out: string | null; guests: number | null; reservation_status: string | null }[]>`
      select guest_name, channel, property_id, to_char(check_in, 'Dy DD Mon YYYY') as check_in, to_char(check_out, 'Dy DD Mon YYYY') as check_out, guests, reservation_status
      from inbox_threads where id = ${threadId}`;
    const msgs = (await t<{ incoming: boolean; body: string; body_en: string | null }[]>`
      select incoming, body, body_en from inbox_messages where thread_id = ${threadId} and body <> '' order by sent_at desc limit 16`).reverse();
    const booked = BOOKED.has(th.reservation_status ?? "");
    const props = await accountProperties(accountId);
    const p = props.find((x) => x.id === th.property_id);
    const site = SITE_NAME[th.channel ?? ""] ?? "the booking site";
    const latest = msgs.filter((m) => m.incoming).slice(-3).map((m) => m.body_en || m.body).join(" ");
    const past = p ? await pastAnswers(accountId, threadId, p.id, latest).catch(() => []) : [];
    const out = await draftGuestReply({
      past,
      guest: (th.guest_name || "there").split(/\s+/)[0], site, booked,
      status: STATUS_TEXT[th.reservation_status ?? ""] ?? "Not known (treat as not booked)",
      stay: th.check_in && th.check_out ? `${th.check_in} to ${th.check_out}${th.guests ? `, ${th.guests} guest${th.guests === 1 ? "" : "s"}` : ""}` : "dates not known",
      listing: p ? `${p.name}${p.city ? `, ${p.city}` : ""}` : "not matched to a TrustiHost listing",
      today: new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" }),
      knowledge: p ? await replyKnowledge(p.id, booked) : "",
      nearby: p ? await localGuide(p.id).catch(() => null) : null,
      messages: msgs.map((m) => ({ from: m.incoming ? "guest" : "host", text: (m.body_en || m.body).slice(0, 2000) })),
    });
    if (!out?.reply.trim()) throw new Error("no draft");
    const warnings = checkDraft(out.reply, booked, p ? await hiddenUntilBooked(p.id) : []);
    await t`update inbox_drafts set status = 'ready', body = ${out.reply.trim()}, needs_host = ${out.needs_host || warnings.length > 0},
      missing = ${t.json(out.missing.slice(0, 8))}, warnings = ${t.json(warnings)}, learned = ${past.length}, updated_at = now() where id = ${id}`;
  } catch (e) {
    await t`update inbox_drafts set status = 'failed', updated_at = now() where id = ${id}`;
    throw e;
  }
  return id;
}

/** Things in a draft that break the booking sites' rules, caught even if the AI slipped. */
function checkDraft(text: string, booked: boolean, hidden: string[]): string[] {
  const w: string[] = [];
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|co\.uk|uk|net|org|io)\b/i.test(text)) w.push("It contains a link. Booking sites don't allow links in messages.");
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(text)) w.push("It contains an email address. Booking sites don't allow these.");
  if (/(\+?\d[\d\s-]{8,}\d)/.test(text.replace(/\b\d{1,2}[:.]\d{2}\b/g, ""))) w.push("It may contain a phone number. Booking sites don't allow these.");
  if (/\[[^\]]{2,60}\]/.test(text)) w.push("It has a [gap] for you to fill in.");
  const low = text.toLowerCase();
  if (!booked && (/password|passcode|lock ?box|key ?safe|key box|door code|keypad|entry code|access code/i.test(text) || hidden.some((h) => low.includes(h))))
    w.push("It may give away the Wi-Fi password or how to get in, before the booking is confirmed. Airbnb only allows these after booking.");
  return w;
}

/** Bits of the property info that only booked guests may see (the Wi-Fi password, a short run of the arrival steps). */
async function hiddenUntilBooked(propertyId: string): Promise<string[]> {
  try {
    const d = await rawProfile(propertyId);
    const a = (d.arrival ?? {}) as Record<string, unknown>;
    const out: string[] = [];
    if (typeof a.wifi_password === "string" && a.wifi_password.trim().length >= 4) out.push(a.wifi_password.trim().toLowerCase());
    for (const k of d.knowledge ?? []) if (/arrival|access/i.test(k.topic)) out.push(...(k.body.toLowerCase().match(/\b\w{6,}\b/g) ?? []).filter((x) => /\d/.test(x)));
    return out;
  } catch { return []; }
}

export type Draft = { id: string; status: string; body: string; needs_host: boolean; missing: string[]; warnings: string[]; learned?: number; created_at: string };

/** This listing plus its duplicates (same Best Bookings group) and other rooms in the same building. */
async function relatedProperties(accountId: string, propertyId: string): Promise<{ id: string; name: string }[]> {
  const s = await db();
  return s<{ id: string; name: string }[]>`
    select p.id::text, p.name from properties p, properties me
    where me.id = ${propertyId} and p.account_id = ${accountId}
      and (p.id = me.id or (me.home_group is not null and p.home_group = me.home_group) or (me.building <> '' and p.building = me.building))`;
}

const STOP = new Set("the a an and or but to of in on at for is are was were be been it this that with we you i me my our your can could would will do does did have has had there here what when where how any if as so not no yes hi hello thanks thank please from by about just also get just".split(" "));
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)));

/**
 * The host's past replies to guests on this home and its duplicates/rooms, most relevant to the latest question first.
 * Each pairs a guest message with the host reply that followed it, from other conversations in the last year.
 */
export async function pastAnswers(accountId: string, threadId: string, propertyId: string, latest: string, max = 6) {
  const props = await relatedProperties(accountId, propertyId);
  if (!props.length) return [];
  const names = new Map(props.map((p) => [p.id, p.name]));
  const t = await inboxDb(accountId);
  const rows = await t<{ property_id: string; guest: string; host: string; sent_at: Date }[]>`
    select th.property_id::text, coalesce(g.body_en, g.body) as guest, coalesce(o.body_en, o.body) as host, o.sent_at
    from inbox_messages o
    join inbox_threads th on th.id = o.thread_id
    join lateral (select body, body_en from inbox_messages g where g.thread_id = o.thread_id and g.incoming and g.sent_at < o.sent_at and g.body <> ''
                  order by g.sent_at desc limit 1) g on true
    where not o.incoming and o.body <> '' and length(o.body) > 15 and th.id <> ${threadId} and coalesce(o.sender, '') not in (${AUTO_SENDER}, ${CHECKIN_SENDER})
      and th.property_id::text = any(${props.map((p) => p.id)}) and o.sent_at > now() - interval '365 days'
    order by o.sent_at desc limit 400`;
  const want = words(latest);
  const scored = rows.map((r, i) => {
    const g = words(r.guest); let hit = 0; for (const w of want) if (g.has(w)) hit++;
    return { r, score: hit * 10 + (r.property_id === propertyId ? 2 : 0) - i / 100 };
  }).sort((a, b) => b.score - a.score);
  const seen = new Set<string>(); const out: { guest: string; host: string; listing: string }[] = [];
  for (const { r } of scored) {
    const key = r.host.slice(0, 80); if (seen.has(key)) continue; seen.add(key);
    out.push({ guest: r.guest.slice(0, 500), host: r.host.slice(0, 700), listing: names.get(r.property_id) ?? "this home" });
    if (out.length >= max) break;
  }
  return out;
}

/** The draft waiting on this conversation's latest guest message, if any. */
export async function currentDraft(accountId: string, threadId: string): Promise<Draft | null> {
  const t = await inboxDb(accountId);
  const [d] = await t<Draft[]>`
    select d.id, d.status, d.body, d.needs_host, d.missing, d.warnings, d.learned, d.created_at from inbox_drafts d
    where d.thread_id = ${threadId} and d.status in ('working', 'ready', 'failed')
      and d.for_message = (select id from inbox_messages m where thread_id = ${threadId} and not exists (select 1 from inbox_auto x where x.thread_id = ${threadId} and x.ext = m.external_id) order by sent_at desc, external_id desc limit 1)
    order by d.created_at desc limit 1`;
  if (d?.status === "working" && Date.now() - new Date(d.created_at).getTime() > 3 * 60_000) return { ...d, status: "failed" };
  return d ?? null;
}

/** Sends an approved draft (as written, or as the host edited it), or discards it. */
export async function decideDraft(accountId: string, threadId: string, draftId: string, action: "send" | "discard", staffName: string, text?: string, translateTo?: string | null) {
  const t = await inboxDb(accountId);
  const [d] = await t<{ body: string; status: string }[]>`select body, status from inbox_drafts where id = ${draftId} and thread_id = ${threadId}`;
  if (!d) throw new HttpError(404, "That draft has gone. It may have been replaced by a newer one.");
  if (d.status === "sent") throw new HttpError(409, "This draft has already been sent.");
  if (action === "discard") { await t`update inbox_drafts set status = 'discarded', decided_by = ${staffName}, updated_at = now() where id = ${draftId}`; return null; }
  const body = (text ?? d.body).trim();
  if (!body) throw new HttpError(400, "The reply is empty.");
  if (/\[[^\]]{2,60}\]/.test(body)) throw new HttpError(400, "Fill in the [gaps] in the reply before sending it.");
  // Claim it first, so a double tap can't send it twice.
  const [ok] = await t<{ id: string }[]>`update inbox_drafts set status = 'sent', decided_by = ${staffName}, body = ${body}, updated_at = now() where id = ${draftId} and status in ('ready', 'failed') returning id`;
  if (!ok) throw new HttpError(409, "This draft is being sent or has changed. Refresh and try again.");
  try { return await sendMessage(accountId, threadId, body, staffName, translateTo); }
  catch (e) { await t`update inbox_drafts set status = 'ready', updated_at = now() where id = ${draftId}`; throw e; }
}

/** Conversations with a draft ready for the host, for the list. */
export async function threadsWithDrafts(accountId: string): Promise<Set<string>> {
  const t = await inboxDb(accountId);
  const rows = await t<{ thread_id: string }[]>`
    select d.thread_id::text from inbox_drafts d join lateral (select id from inbox_messages m where m.thread_id = d.thread_id and not exists (select 1 from inbox_auto x where x.thread_id = d.thread_id and x.ext = m.external_id) order by sent_at desc, external_id desc limit 1) l on l.id = d.for_message
    where d.status = 'ready'`;
  return new Set(rows.map((r) => r.thread_id));
}

/* ---------- Instant reply to a guest's first enquiry (sent automatically, if the host switches it on) ---------- */

export const AUTO_SENDER = "TrustiHost auto-reply";
export const AUTO_DEFAULT = "Hi {name}, thank you so much for your message about {listing}! We've received it and someone from our team will be with you shortly.";
const FIRST_ENQUIRY = new Set(["inquiry", "request"]);

type AutoSettings = { on: boolean; text: string; since: Date | null };
export async function autoSettings(accountId: string): Promise<AutoSettings> {
  const a = (await getAccount(accountId)) as (Account & { auto_first_reply?: boolean; auto_first_text?: string | null; auto_first_since?: Date | null }) | null;
  return { on: !!a?.auto_first_reply, text: a?.auto_first_text?.trim() || AUTO_DEFAULT, since: a?.auto_first_since ?? null };
}

/**
 * Sends the instant reply when this conversation is a new enquiry or booking request whose guest has only just written
 * for the first time: the host hasn't replied, nothing was auto-sent before, and the message arrived after the setting
 * was switched on (and within the last 2 hours). Never sent twice to the same conversation.
 */
export async function autoFirstReply(accountId: string, threadId: string): Promise<boolean> {
  const set = await autoSettings(accountId);
  if (!set.on) return false;
  const t = await inboxDb(accountId);
  const [th] = await t<{ reservation_status: string | null; guest_name: string | null; property_id: string | null; first_in: Date | null; outgoing: number }[]>`
    select th.reservation_status, th.guest_name, th.property_id,
      (select min(sent_at) from inbox_messages m where m.thread_id = th.id and m.incoming) as first_in,
      (select count(*)::int from inbox_messages m where m.thread_id = th.id and not m.incoming) as outgoing
    from inbox_threads th where th.id = ${threadId}`;
  if (!th || !FIRST_ENQUIRY.has(th.reservation_status ?? "") || th.outgoing > 0 || !th.first_in) return false;
  const since = Math.max(Date.now() - 2 * 3600_000, set.since?.getTime() ?? 0);
  if (th.first_in.getTime() < since - 60_000) return false; // an old conversation: don't reply out of the blue
  const [claim] = await t<{ thread_id: string }[]>`insert into inbox_auto (thread_id) values (${threadId}) on conflict do nothing returning thread_id`;
  if (!claim) return false;
  const props = await accountProperties(accountId);
  const p = props.find((x) => x.id === th.property_id);
  const first = (th.guest_name || "").trim().split(/\s+/)[0] || "there";
  const text = set.text.replace(/\{name\}/g, first).replace(/\{listing\}/g, p?.name || "our place").trim();
  try {
    await translateThread(accountId, threadId).catch(() => undefined); // so a guest writing in another language gets it in theirs
    const lang = await guestLanguage(accountId, threadId).catch(() => null);
    let sent;
    try { sent = await sendMessage(accountId, threadId, text, AUTO_SENDER, lang); }
    catch (e) { if (!lang) throw e; sent = await sendMessage(accountId, threadId, text, AUTO_SENDER, null); } // translation failed: send in English
    await t`update inbox_auto set status = 'sent', ext = ${sent.id} where thread_id = ${threadId}`;
    return true;
  } catch (e) {
    await t`update inbox_auto set status = 'failed' where thread_id = ${threadId}`;
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Check-in message: on the day a confirmed guest arrives, send them the link to report a problem, which goes
   straight to the maintenance team. Sent once per stay, from the chosen time (UK) until 10pm that day. */

export const CHECKIN_SENDER = "TrustiHost check-in message";
export const CHECKIN_DEFAULT =
  "Hi {name}, welcome to {listing}! We hope you settle in well. If anything isn't working during your stay, report it here and our maintenance team will look after you: {link}";
export const CHECKIN_TIMES = ["10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"];
export type CheckinSettings = { on: boolean; text: string; at: string; since: Date | null };

export async function checkinSettings(accountId: string): Promise<CheckinSettings> {
  const a = (await getAccount(accountId)) as (Account & { checkin_msg?: boolean; checkin_msg_text?: string | null; checkin_msg_at?: string | null; checkin_msg_since?: Date | null }) | null;
  return { on: !!a?.checkin_msg, text: a?.checkin_msg_text?.trim() || CHECKIN_DEFAULT, at: a?.checkin_msg_at || "15:00", since: a?.checkin_msg_since ?? null };
}

/** The guest report link for a listing: the same address its QR code opens. */
export async function reportLink(accountId: string, propertyId: string | null): Promise<string | null> {
  if (!propertyId) return null;
  const s = await db();
  const [p] = await s<{ slug: string; subdomain: string | null }[]>`
    select p.slug, a.subdomain from properties p join accounts a on a.id = p.account_id where p.id = ${propertyId} and p.account_id = ${accountId}`;
  return p ? `${guestOrigin(p.subdomain)}/p/${p.slug}` : null;
}

export function checkinText(template: string, guest: string | null, listing: string | null, link: string) {
  const first = (guest || "").trim().split(/\s+/)[0] || "there";
  let out = template.replace(/\{name\}/g, first).replace(/\{listing\}/g, listing || "your stay").replace(/\{link\}/g, link).trim();
  if (!out.includes(link)) out += ` ${link}`; // the link is the point of the message
  return out;
}

function london(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const g = (t: string) => parts.find((x) => x.type === t)!.value;
  return { day: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
}

/** Run by the 10-minute job: sends today's check-in messages that are due. Returns how many were sent. */
export async function checkinMessages(accountId: string, now = new Date()): Promise<number> {
  const set = await checkinSettings(accountId);
  if (!set.on) return 0;
  const { day, time } = london(now);
  if (time < set.at || time >= "22:00") return 0;
  const t = await inboxDb(accountId);
  const due = await t<{ id: string; guest_name: string | null; property_id: string | null }[]>`
    select th.id, th.guest_name, th.property_id::text from inbox_threads th
    left join inbox_checkin c on c.thread_id = th.id
    where th.source = ${SRC} and th.check_in = ${day}::date and th.reservation_status = 'confirmed' and not th.archived
      and (c.thread_id is null or (c.status = 'failed' and c.tries < 3))
    limit 50`;
  if (!due.length) return 0;
  const props = await accountProperties(accountId);
  let sent = 0;
  for (const th of due) {
    const link = await reportLink(accountId, th.property_id);
    if (!link) continue; // no listing to link to
    const [claim] = await t<{ thread_id: string }[]>`
      insert into inbox_checkin (thread_id) values (${th.id})
      on conflict (thread_id) do update set status = 'sending', tries = inbox_checkin.tries + 1
        where inbox_checkin.status = 'failed' and inbox_checkin.tries < 3
      returning thread_id`;
    if (!claim) continue;
    const text = checkinText(set.text, th.guest_name, props.find((p) => p.id === th.property_id)?.name ?? null, link);
    try {
      await translateThread(accountId, th.id).catch(() => undefined);
      const lang = await guestLanguage(accountId, th.id).catch(() => null);
      let out;
      try { out = await sendMessage(accountId, th.id, text, CHECKIN_SENDER, lang); }
      catch (e) { if (!lang) throw e; out = await sendMessage(accountId, th.id, text, CHECKIN_SENDER, null); }
      await t`update inbox_checkin set status = 'sent', ext = ${out.id} where thread_id = ${th.id}`;
      sent++;
    } catch (e) {
      await t`update inbox_checkin set status = 'failed' where thread_id = ${th.id}`;
      console.error("check-in message failed", th.id, e);
    }
  }
  return sent;
}
