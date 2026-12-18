import webpush from "web-push";
import { db } from "./db";
import { encrypt, decrypt } from "./crypto";
import { notify as pushToApp } from "./push";
import { twilio, twilioReady, portalUrl } from "./alerts";
import { e164 } from "./phone";

/**
 * Every notification goes through here. Each one is saved (so it shows under the bell), then delivered to the
 * person's phone app and web browsers. If neither reaches them, and they allow it, it's sent as a text message.
 */

export const KINDS = {
  // hosts
  crew_message: { label: "A cleaner messages you", side: "host", text: true },
  whatsapp_message: { label: "A guest messages you on WhatsApp", side: "host", text: false },
  clean_needed: { label: "A clean needs a cleaner", side: "host", text: true },
  clean_done: { label: "A clean is finished (guest ready)", side: "host", text: true },
  invoice_received: { label: "A cleaner sends you an invoice", side: "host", text: true },
  statement_due: { label: "A landlord statement needs amounts", side: "host", text: false },
  site_booking: { label: "A guest books or asks to book on your website", side: "host", text: true },
  channel_booking: { label: "A booking comes in or is cancelled on Airbnb, Booking.com or Vrbo", side: "host", text: false },
  guest_message: { label: "A guest messages you on Airbnb, Booking.com or Vrbo", side: "host", text: false },
  va_ticket: { label: "A VA Desk ticket is given to you", side: "host", text: false },
  maintenance_job: { label: "A maintenance job comes in, needs a technician or is given to you", side: "host", text: false },
  host_connect: { label: "Pass the Booking: offers, swaps and referral fees", side: "host", text: true },
  guest_review: { label: "A guest leaves a review on Airbnb, Booking.com, Vrbo or Expedia", side: "host", text: false },
  bill_due: { label: "A bill is past its due date and not marked as paid", side: "host", text: false },
  bank_reconnect: { label: "Your bank connection for bills needs reconnecting", side: "host", text: false },
  bill_amount: { label: "A bill's amount changes, seen in your bank payments", side: "host", text: false },
  repull_paused: { label: "Listings are paused because you have more than your plan covers", side: "host", text: false },
  repull_cap: { label: "Repull refused to switch on listings (TrustiHost owner)", side: "host", text: false },
  account_deletion: { label: "A customer deletes their TrustiHost account (TrustiHost owner)", side: "host", text: false },
  // cleaners
  host_message: { label: "Your host messages you", side: "cleaner", text: true },
  clean_update: { label: "New, changed or cancelled cleans", side: "cleaner", text: true },
  daily_summary: { label: "Morning summary of today's cleans", side: "cleaner", text: true },
  invoice_paid: { label: "Your invoice is marked as paid", side: "cleaner", text: true },
} as const;
export type Kind = keyof typeof KINDS;
export type Channel = "app" | "browser" | "text" | "always";
/** `text`: text me if the app/browser alert didn't reach me. `always` (with text): text me every time, even when it did. */
export type Prefs = Record<Kind, Record<Channel, boolean>>;
/** Messages only get one text until the person catches up, so a chatty conversation doesn't flood their phone. */
/** Never sent as a text message: maintenance alerts go to the app and browser only. */
const NEVER_TEXT: Kind[] = ["maintenance_job"];
const ONE_TEXT_UNTIL_READ: Kind[] = ["crew_message", "host_message", "whatsapp_message", "guest_message"];

const SCHEMA = `
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null,
  account_id uuid not null,
  kind text not null,
  title text not null,
  body text not null default '',
  url text not null default '',
  dedupe text,
  texted boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_staff_idx on notifications(staff_id, created_at desc);
create unique index if not exists notifications_dedupe_idx on notifications(staff_id, dedupe) where dedupe is not null;
create table if not exists notify_prefs (staff_id uuid primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists app_settings (key text primary key, value text not null);
alter table push_devices add column if not exists web jsonb;
`;
let ready: Promise<unknown> | null = null;
export async function ndb() {
  const s = await db();
  ready ??= (async () => {
    // push_devices is created by the phone-app code; make sure it exists before adding to it.
    await s.unsafe(`create table if not exists push_devices (token text primary key, staff_id uuid not null, platform text not null default 'ios',
      created_at timestamptz not null default now(), last_seen timestamptz not null default now()); alter table push_devices add column if not exists also uuid[] not null default '{}';`);
    await s.unsafe(SCHEMA);
  })().catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

/* ---------- preferences ---------- */

export function defaultPrefs(): Prefs {
  const out = {} as Prefs;
  for (const k of Object.keys(KINDS) as Kind[]) out[k] = { app: true, browser: true, text: KINDS[k].text, always: false };
  return out;
}
export async function prefsOf(staffId: string): Promise<Prefs> {
  const s = await ndb();
  const [r] = await s<{ data: Partial<Prefs> }[]>`select data from notify_prefs where staff_id = ${staffId}`;
  const p = defaultPrefs();
  for (const k of Object.keys(p) as Kind[]) if (r?.data?.[k]) p[k] = { ...p[k], ...r.data[k] };
  return p;
}
export async function savePrefs(staffIds: string[], prefs: Partial<Prefs>) {
  const clean: Partial<Prefs> = {};
  for (const k of Object.keys(KINDS) as Kind[]) {
    const v = prefs[k];
    if (v && typeof v === "object") clean[k] = { app: v.app !== false, browser: v.browser !== false, text: v.text === true, always: v.text === true && v.always === true };
  }
  const s = await ndb();
  for (const id of staffIds) await s`insert into notify_prefs (staff_id, data) values (${id}, ${s.json(clean)})
    on conflict (staff_id) do update set data = excluded.data, updated_at = now()`;
}

/* ---------- browser notifications (Web Push) ---------- */

/** The site's own Web Push keys, made once and kept in the database, so there's nothing to set up. */
let vapid: Promise<{ publicKey: string; privateKey: string }> | null = null;
export function vapidKeys() {
  vapid ??= (async () => {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    const s = await ndb();
    const [row] = await s<{ value: string }[]>`select value from app_settings where key = 'vapid'`;
    if (row) { const v = JSON.parse(row.value); return { publicKey: v.publicKey, privateKey: decrypt(v.privateKey)! }; }
    const k = webpush.generateVAPIDKeys();
    await s`insert into app_settings (key, value) values ('vapid', ${JSON.stringify({ publicKey: k.publicKey, privateKey: encrypt(k.privateKey) })}) on conflict (key) do nothing`;
    const [again] = await s<{ value: string }[]>`select value from app_settings where key = 'vapid'`;
    const v = JSON.parse(again.value);
    return { publicKey: v.publicKey, privateKey: decrypt(v.privateKey)! };
  })().catch((e) => { vapid = null; throw e; });
  return vapid;
}

type WebSub = { endpoint: string; keys: { p256dh: string; auth: string } };
export async function addBrowser(staffId: string, also: string[], sub: WebSub) {
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error("bad subscription");
  const s = await ndb();
  await s`insert into push_devices (token, staff_id, platform, also, web) values (${sub.endpoint}, ${staffId}, 'web', ${also}, ${s.json(sub)})
    on conflict (token) do update set staff_id = excluded.staff_id, also = excluded.also, web = excluded.web, last_seen = now()`;
}
/** Turns pop-ups off for a browser, but only one signed up by this person (so nobody can switch off someone else's). */
export async function removeBrowser(endpoint: string, staffIds: string[]) {
  const s = await ndb();
  await s`delete from push_devices where token = ${endpoint} and platform = 'web' and staff_id = any(${staffIds})`;
}

async function pushToBrowsers(staffIds: string[], msg: { title: string; body: string; url: string; tag: string; badge?: number }) {
  const s = await ndb();
  const subs = await s<{ token: string; web: WebSub }[]>`select token, web from push_devices where platform = 'web' and web is not null
    and (staff_id = any(${staffIds}) or also && ${staffIds}::uuid[])`;
  if (!subs.length) return 0;
  const k = await vapidKeys();
  const subject = process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL : "https://trustihost.com";
  let sent = 0;
  await Promise.all(subs.map(async (x) => {
    try {
      await webpush.sendNotification(x.web, JSON.stringify(msg), { vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 60 * 60 * 24, timeout: 8000 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await s`delete from push_devices where token = ${x.token}`;
      else console.error("browser push failed", code ?? e);
    }
  }));
  return sent;
}

/* ---------- sending ---------- */

export type Note = { kind: Kind; title: string; body: string; url: string; dedupe?: string };

/**
 * Saves the notification for each person and delivers it.
 * `textLink` says where a text message should point (cleaners sign in at the main address, hosts at their own).
 */
export async function send(accountId: string, staffIds: string[], n: Note, opts: { textLink?: "host" | "main" } = {}) {
  const s = await ndb();
  const people = staffIds.length ? await s<{ id: string; phone: string; name: string }[]>`select id, phone, name from technicians where id = any(${staffIds}) and active` : [];
  for (const p of people) {
    try {
      const [row] = await s<{ id: string }[]>`insert into notifications (staff_id, account_id, kind, title, body, url, dedupe)
        values (${p.id}, ${accountId}, ${n.kind}, ${n.title}, ${n.body.slice(0, 500)}, ${n.url}, ${n.dedupe ?? null})
        on conflict (staff_id, dedupe) where dedupe is not null do nothing returning id`;
      if (!row) continue; // already told them about this
      const prefs = (await prefsOf(p.id))[n.kind];
      const badge = await unreadCount([p.id, ...(await siblingsOf(p.id))]);
      let reached = 0;
      if (prefs.app) reached += await pushToApp([p.id], { title: n.title, body: n.body, url: n.url, badge }).catch(() => 0);
      if (prefs.browser) reached += await pushToBrowsers([p.id], { title: n.title, body: n.body.slice(0, 180), url: n.url, tag: n.dedupe ?? row.id, badge }).catch(() => 0);
      // Texts are a backup when nothing else reached them, or every time if they chose "Always".
      if (!prefs.text || NEVER_TEXT.includes(n.kind) || !twilioReady() || (reached && !prefs.always)) continue;
      const phone = e164(p.phone);
      if (!phone) continue;
      if (ONE_TEXT_UNTIL_READ.includes(n.kind)) {
        const [already] = await s`select 1 from notifications where staff_id = ${p.id} and kind = ${n.kind} and texted and read_at is null and id <> ${row.id} limit 1`;
        if (already) continue;
      }
      let sub: string | null = null;
      if (opts.textLink !== "main") [{ subdomain: sub }] = await s<{ subdomain: string | null }[]>`select subdomain from accounts where id = ${accountId}`;
      const link = portalUrl(n.url, sub);
      const text = `${n.title}: ${n.body.slice(0, 220)}${n.body.length > 220 ? "…" : ""}\n${link}`;
      await twilio("Messages", { To: phone, Body: text });
      await s`update notifications set texted = true where id = ${row.id}`;
    } catch (e) { console.error("notification failed", n.kind, e); }
  }
}

/** Other logins of the same cleaner at other hosts (matched by email), so the app badge counts everything. */
async function siblingsOf(staffId: string): Promise<string[]> {
  const s = await db();
  const rows = await s<{ id: string }[]>`select o.id from technicians t join technicians o on lower(o.email) = lower(t.email) and o.id <> t.id and o.active
      and ((o.cleaning_only and t.cleaning_only) or (o.maintenance_only and t.maintenance_only))
    where t.id = ${staffId} and (t.cleaning_only or t.maintenance_only)`;
  return rows.map((r) => r.id);
}

/** Admins who run the host side of an account. */
export async function hostsOf(accountId: string): Promise<string[]> {
  const s = await db();
  return (await s<{ id: string }[]>`select id from technicians where account_id = ${accountId} and active and is_admin and not cleaning_only and not maintenance_only`).map((r) => r.id);
}

/* ---------- reading ---------- */

export async function unreadCount(staffIds: string[]) {
  const s = await ndb();
  return (await s<{ n: number }[]>`select count(*)::int as n from notifications where staff_id = any(${staffIds}) and read_at is null`)[0].n;
}
/** New (not yet cleared) notifications, or with `cleared` the ones already cleared in the last 30 days. */
export async function listFor(staffIds: string[], opts: { cleared?: boolean; limit?: number } = {}) {
  const s = await ndb();
  return s<{ id: string; staff_id: string; account_id: string; kind: Kind; title: string; body: string; url: string; read_at: Date | null; created_at: Date }[]>`
    select id, staff_id, account_id, kind, title, body, url, read_at, created_at from notifications where staff_id = any(${staffIds})
      and ${opts.cleared ? s`read_at is not null and created_at > now() - interval '30 days'` : s`read_at is null`}
    order by created_at desc limit ${opts.limit ?? (opts.cleared ? 100 : 200)}`;
}
export async function clearedCount(staffIds: string[]) {
  const s = await ndb();
  return (await s<{ n: number }[]>`select count(*)::int as n from notifications where staff_id = any(${staffIds}) and read_at is not null and created_at > now() - interval '30 days'`)[0].n;
}
/** Deletes cleared notifications older than 30 days (run by the background job). */
export async function pruneNotifications() {
  const s = await ndb();
  await s`delete from notifications where read_at is not null and created_at < now() - interval '30 days'`;
}
/** Marks notifications read: one, all, or the ones that point at a page the person has now opened. */
export async function markRead(staffIds: string[], what: { id?: string; all?: boolean; urlPrefix?: string }) {
  const s = await ndb();
  if (what.all) await s`update notifications set read_at = now() where staff_id = any(${staffIds}) and read_at is null`;
  else if (what.id) await s`update notifications set read_at = now() where staff_id = any(${staffIds}) and id = ${what.id} and read_at is null`;
  else if (what.urlPrefix) await s`update notifications set read_at = now() where staff_id = any(${staffIds}) and read_at is null and url like ${what.urlPrefix.replace(/[%_]/g, "") + "%"}`;
}
