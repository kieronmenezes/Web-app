import { HttpError } from "./errors";
import { channelDb, accountProperties } from "./channels";
import { getAccount, type Account } from "./billing";
import { accessToken, hostawayConfigured, hostawayCreds, HOSTAWAY_API } from "./hostaway";

/**
 * Unified Inbox: guest conversations pulled from Hostaway (for now) into the host's own database, so the inbox loads
 * instantly and keeps its history. Later, Airbnb, Booking.com and others will feed the same tables directly.
 */

const INBOX_SCHEMA = `
create table if not exists inbox_threads (
  id uuid primary key default gen_random_uuid(),
  source text not null,                 -- hostaway (later: airbnb, booking, ...)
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
export async function inboxDb(accountId: string): Promise<Sql> {
  const t = await channelDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(INBOX_SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

/**
 * While TrustiHost is in production mode the inbox is switched on for TrustiHost's own account only, reading its
 * Hostaway inbox. Other hosts keep the "coming soon" page until the direct Airbnb/Booking.com connections are built.
 */
export const inboxEnabled = (a: Account | null | undefined) => !!a?.is_owner && hostawayConfigured(a);

export async function requireInbox(accountId: string) {
  const a = await getAccount(accountId);
  if (!a?.is_owner) throw new HttpError(403, "The Unified Inbox isn't switched on for your account yet.");
  if (!hostawayConfigured(a)) throw new HttpError(400, "Connect Hostaway first: add the Hostaway Account ID and API key.");
  return a;
}

/* ---------- Hostaway ---------- */

const tokens = new Map<string, { token: string; at: number }>();
async function token(a: Account) {
  const hit = tokens.get(a.id);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.token;
  const t = await accessToken(hostawayCreds(a));
  tokens.set(a.id, { token: t, at: Date.now() });
  return t;
}

async function ha<T>(a: Account, path: string, init?: RequestInit): Promise<T> {
  const call = async () => fetch(`${HOSTAWAY_API}${path}`, { ...init, headers: { Authorization: `Bearer ${await token(a)}`, "Cache-control": "no-cache", ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
  let res = await call();
  if (res.status === 401 || res.status === 403) { tokens.delete(a.id); res = await call(); } // token expired or revoked
  if (res.status === 429) throw new HttpError(503, "Hostaway is limiting requests right now. Try again in a minute.");
  if (!res.ok) throw new HttpError(502, `Hostaway didn't respond normally (status ${res.status}).`);
  const data = (await res.json()) as { status?: string; result?: T; message?: string };
  if (data.status && data.status !== "success") throw new HttpError(502, `Hostaway said: ${String(data.message || data.status).slice(0, 200)}`);
  return data.result as T;
}

type HaReservation = { id?: number | string; listingMapId?: number | string; channelName?: string; guestName?: string; guestFirstName?: string; guestLastName?: string;
  guestEmail?: string; phone?: string; guestPicture?: string; arrivalDate?: string; departureDate?: string; status?: string; numberOfGuests?: number };
type HaConversation = { id: number | string; listingMapId?: number | string; reservationId?: number | string; recipientName?: string; guestName?: string;
  recipientEmail?: string; recipientPicture?: string; messageSentOn?: string | null; messageReceivedOn?: string | null; latestActivityOn?: string | null;
  updatedOn?: string | null; isArchived?: number | boolean; Reservation?: HaReservation | null; reservation?: HaReservation | null };
type HaMessage = { id: number | string; body?: string | null; isIncoming?: number | boolean; status?: string; insertedOn?: string; date?: string | null;
  sentChannelDate?: string | null; createdOn?: string; communicationType?: string; imagesUrls?: string[] | null; attachments?: { url?: string; name?: string }[] | null };

const CHANNELS: [RegExp, string][] = [[/airbnb/i, "airbnb"], [/booking/i, "booking"], [/vrbo|homeaway/i, "vrbo"], [/expedia/i, "expedia"], [/google/i, "google"], [/direct|website|manual|owner|hostaway/i, "direct"]];
const channelOf = (name?: string) => CHANNELS.find(([re]) => re.test(name || ""))?.[1] ?? "other";

/** Hostaway sends "2026-12-03 10:15:41" in UTC, without a zone. */
function when(v?: string | null): Date | null {
  if (!v) return null;
  const s = /[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : v.replace(" ", "T") + "Z";
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}
const latest = (...ds: (Date | null)[]) => ds.filter((d): d is Date => !!d).sort((x, y) => y.getTime() - x.getTime())[0] ?? null;
const clean = (s: string | null | undefined, n = 20000) => (s ?? "").replace(/\r\n/g, "\n").trim().slice(0, n);
const isTrue = (v: unknown) => v === true || v === 1 || v === "1";

const syncing = new Map<string, Promise<SyncResult>>();
export type SyncResult = { threads: number; updated: number; messages: number };

/**
 * Pulls the newest conversations (pages of 100) and the messages of any conversation with new activity.
 * Runs once at a time per account.
 */
export function syncHostawayInbox(accountId: string, pages = 1): Promise<SyncResult> {
  const running = syncing.get(accountId);
  if (running) return running;
  const p = doSync(accountId, pages).finally(() => syncing.delete(accountId));
  syncing.set(accountId, p);
  return p;
}

async function doSync(accountId: string, pages: number): Promise<SyncResult> {
  const a = await requireInbox(accountId);
  const t = await inboxDb(accountId);
  try {
    const props = await accountProperties(accountId);
    const byListing = new Map(props.filter((p) => p.hostaway_id).map((p) => [String(p.hostaway_id), p.id]));
    let threads = 0, updated = 0, messages = 0;
    const stale: string[] = [];
    for (let page = 0; page < pages; page++) {
      const list = (await ha<HaConversation[]>(a, `/conversations?limit=100&offset=${page * 100}&includeResources=1`)) ?? [];
      for (const c of list) {
        threads++;
        const r = c.Reservation ?? c.reservation ?? null;
        const ext = String(c.id);
        const listing = String(c.listingMapId ?? r?.listingMapId ?? "");
        const guest = clean(c.recipientName || c.guestName || r?.guestName || [r?.guestFirstName, r?.guestLastName].filter(Boolean).join(" ") || "Guest", 120);
        const last = latest(when(c.messageReceivedOn), when(c.messageSentOn), when(c.latestActivityOn));
        const [row] = await t<{ id: string; last_message_at: Date | null; messages_synced_at: Date | null }[]>`
          insert into inbox_threads (source, external_id, property_id, listing_ref, reservation_ref, guest_name, guest_email, guest_phone, guest_picture, channel,
            check_in, check_out, reservation_status, guests, last_message_at, archived)
          values ('hostaway', ${ext}, ${byListing.get(listing) ?? null}, ${listing || null}, ${c.reservationId != null ? String(c.reservationId) : null}, ${guest},
            ${clean(c.recipientEmail || r?.guestEmail, 200) || null}, ${clean(r?.phone, 40) || null}, ${clean(c.recipientPicture || r?.guestPicture, 500) || null},
            ${r ? channelOf(r.channelName) : null}, ${r?.arrivalDate?.slice(0, 10) || null}, ${r?.departureDate?.slice(0, 10) || null}, ${r?.status ?? null},
            ${r?.numberOfGuests ?? null}, ${last}, ${isTrue(c.isArchived)})
          on conflict (source, external_id) do update set property_id = excluded.property_id, listing_ref = excluded.listing_ref, reservation_ref = excluded.reservation_ref,
            guest_name = excluded.guest_name, guest_email = coalesce(excluded.guest_email, inbox_threads.guest_email), guest_phone = coalesce(excluded.guest_phone, inbox_threads.guest_phone),
            guest_picture = coalesce(excluded.guest_picture, inbox_threads.guest_picture), channel = coalesce(excluded.channel, inbox_threads.channel),
            check_in = coalesce(excluded.check_in, inbox_threads.check_in), check_out = coalesce(excluded.check_out, inbox_threads.check_out),
            reservation_status = coalesce(excluded.reservation_status, inbox_threads.reservation_status), guests = coalesce(excluded.guests, inbox_threads.guests),
            last_message_at = greatest(excluded.last_message_at, inbox_threads.last_message_at), archived = excluded.archived
          returning id, last_message_at, messages_synced_at`;
        // Only fetch messages for conversations with activity since we last looked (or never fetched).
        if (!row.messages_synced_at || (last && last > row.messages_synced_at)) stale.push(row.id);
        else continue;
        updated++;
      }
      if (list.length < 100) break;
    }
    // Fetch messages a few at a time, newest conversations first, so a first sync doesn't hammer Hostaway.
    const order = await t<{ id: string }[]>`select id from inbox_threads where id = any(${stale}) order by last_message_at desc nulls last`;
    const queue = order.map((x) => x.id).slice(0, 120);
    const workers = Array.from({ length: 4 }, async () => { for (let id = queue.shift(); id; id = queue.shift()) messages += await syncThreadMessages(accountId, id, a, t); });
    await Promise.all(workers);
    await t`insert into inbox_sync (source, synced_at, error) values ('hostaway', now(), null) on conflict (source) do update set synced_at = now(), error = null`;
    return { threads, updated, messages };
  } catch (e) {
    await t`insert into inbox_sync (source, synced_at, error) values ('hostaway', now(), ${String((e as Error).message).slice(0, 300)})
      on conflict (source) do update set synced_at = now(), error = excluded.error`.catch(() => {});
    throw e;
  }
}

/** Fetches one conversation's newest messages (up to 200) from Hostaway. Returns how many were new. */
export async function syncThreadMessages(accountId: string, threadId: string, a?: Account, t?: Sql): Promise<number> {
  a ??= await requireInbox(accountId);
  t ??= await inboxDb(accountId);
  const [th] = await t<{ external_id: string }[]>`select external_id from inbox_threads where id = ${threadId} and source = 'hostaway'`;
  if (!th) return 0;
  const started = new Date();
  const all: HaMessage[] = [];
  for (let offset = 0; offset < 200; offset += 100) {
    const page = (await ha<HaMessage[]>(a, `/conversations/${encodeURIComponent(th.external_id)}/messages?limit=100&offset=${offset}`)) ?? [];
    all.push(...page);
    if (page.length < 100) break;
  }
  let added = 0;
  for (const m of all) {
    const at = when(m.date) ?? when(m.sentChannelDate) ?? when(m.insertedOn) ?? when(m.createdOn);
    const body = clean(m.body);
    const files = [...(m.imagesUrls ?? []).map((url) => ({ url })), ...(m.attachments ?? []).filter((x) => x?.url).map((x) => ({ url: x.url, name: x.name }))];
    if (!at || (!body && !files.length)) continue;
    const ext = String(m.id);
    if (!isTrue(m.isIncoming)) {
      // A reply sent from TrustiHost was stored straight away; adopt Hostaway's copy of it rather than showing it twice.
      await t`update inbox_messages set external_id = ${ext} where id = (
          select id from inbox_messages where thread_id = ${threadId} and not incoming and sender is not null and body = ${body}
            and abs(extract(epoch from sent_at - ${at}::timestamptz)) < 900 and external_id <> ${ext}
            and not exists (select 1 from inbox_messages x where x.thread_id = ${threadId} and x.external_id = ${ext})
          order by sent_at desc limit 1)`;
    }
    const r = await t`insert into inbox_messages (thread_id, external_id, incoming, body, sent_at, comm_type, status, attachments)
      values (${threadId}, ${ext}, ${isTrue(m.isIncoming)}, ${body}, ${at}, ${m.communicationType ?? null}, ${m.status ?? null}, ${t.json(files)})
      on conflict (thread_id, external_id) do update set body = excluded.body, status = excluded.status, attachments = excluded.attachments
      returning (xmax = 0) as inserted`;
    if (r[0]?.inserted) added++;
  }
  await refreshThread(t, threadId, started);
  return added;
}

/** Recomputes a thread's preview from its stored messages. */
async function refreshThread(t: Sql, threadId: string, syncedAt?: Date) {
  await t`update inbox_threads th set
      last_preview = m.body, last_incoming = m.incoming, last_message_at = greatest(th.last_message_at, m.sent_at),
      messages_synced_at = coalesce(${syncedAt ?? null}::timestamptz, th.messages_synced_at)
    from (select body, incoming, sent_at from inbox_messages where thread_id = ${threadId} order by sent_at desc limit 1) m
    where th.id = ${threadId}`;
  if (syncedAt) await t`update inbox_threads set messages_synced_at = ${syncedAt} where id = ${threadId} and messages_synced_at is distinct from ${syncedAt}`;
}

/** Sends a reply to the guest through Hostaway (which delivers it on the booking site's own messaging). */
export async function sendHostawayMessage(accountId: string, threadId: string, body: string, staffName: string) {
  const a = await requireInbox(accountId);
  const t = await inboxDb(accountId);
  const [th] = await t<{ external_id: string }[]>`select external_id from inbox_threads where id = ${threadId} and source = 'hostaway'`;
  if (!th) throw new HttpError(404, "Conversation not found.");
  const sent = await ha<HaMessage>(a, `/conversations/${encodeURIComponent(th.external_id)}/messages`, { method: "POST", body: JSON.stringify({ body, communicationType: "channel" }) });
  const ext = sent?.id != null ? String(sent.id) : `local-${Date.now()}`;
  await t`insert into inbox_messages (thread_id, external_id, incoming, body, sent_at, comm_type, status, sender)
    values (${threadId}, ${ext}, false, ${body}, now(), 'channel', ${sent?.status ?? "sent"}, ${staffName})
    on conflict (thread_id, external_id) do update set sender = excluded.sender`;
  await t`update inbox_threads set seen_at = now() where id = ${threadId}`;
  await refreshThread(t, threadId);
}
