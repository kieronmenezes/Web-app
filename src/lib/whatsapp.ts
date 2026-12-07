import { createHmac, timingSafeEqual } from "crypto";
import { get as blobGet } from "@vercel/blob";
import { db } from "./db";
import { tenantDb } from "./tenant";
import { decrypt } from "./crypto";
import { getAccount, type Account } from "./billing";
import { HttpError } from "./errors";
import { mainOrigin } from "./domains";
import { e164, PHONE_HELP } from "./phone";
import { hostsOf, send } from "./notifications";

/**
 * WhatsApp Inbox. Each host connects their own WhatsApp business number through their own Twilio account.
 * Guests' messages arrive at /api/whatsapp/hook/<account id> (Twilio signs every one with the host's auth token),
 * are saved in the host's own database, and replies go back out through the host's Twilio account.
 */

const SCHEMA = `
create table if not exists wa_threads (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,            -- the guest's WhatsApp number, +44...
  name text not null default '',         -- their WhatsApp profile name
  property_id uuid,
  last_message_at timestamptz,
  last_preview text,
  last_incoming boolean,
  last_inbound_at timestamptz,           -- WhatsApp only allows free-form replies within 24 hours of this
  seen_at timestamptz,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists wa_threads_last_idx on wa_threads(last_message_at desc nulls last);
create table if not exists wa_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references wa_threads(id) on delete cascade,
  sid text unique,                       -- Twilio's message id
  incoming boolean not null,
  body text not null default '',
  media jsonb not null default '[]',     -- [{ url (Twilio, needs the host's key), type }]
  status text,                           -- received | queued | sent | delivered | read | failed | undelivered
  error text,
  sender text,                           -- team member who sent it
  template text,                         -- name of the approved template used, if any
  sent_at timestamptz not null default now()
);
create index if not exists wa_messages_thread_idx on wa_messages(thread_id, sent_at);
alter table wa_threads add column if not exists photo bytea;          -- a picture the team added for this contact
alter table wa_threads add column if not exists photo_mime text;
alter table wa_threads add column if not exists photo_at timestamptz;
create table if not exists wa_files (                                  -- photos and videos the team sent
  id uuid primary key default gen_random_uuid(),
  thread_id uuid references wa_threads(id) on delete cascade,
  mime text not null,
  data bytea,                            -- small files are kept here
  blob_url text,                         -- larger videos live in Vercel Blob
  blob_access text,
  size bigint not null default 0,
  created_at timestamptz not null default now()
);
`;

type Sql = Awaited<ReturnType<typeof tenantDb>>;
const ready = new WeakMap<object, Promise<void>>();
export async function waDb(accountId: string): Promise<Sql> {
  const t = await tenantDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

/* ---------- the host's connection ---------- */

export type WaCreds = { sid: string; token: string; number: string };
export function waCreds(a: Account | null | undefined): WaCreds | null {
  const token = decrypt(a?.wa_token_enc);
  return a?.wa_sid && token && a.wa_number ? { sid: a.wa_sid, token, number: a.wa_number } : null;
}
export const waConnected = (a: Account | null | undefined) => !!waCreds(a);

export async function requireWhatsApp(accountId: string) {
  const a = await getAccount(accountId);
  const c = waCreds(a);
  if (!a || !c) throw new HttpError(400, "Connect your WhatsApp number first, in Settings.");
  return { account: a, creds: c };
}

/** Where Twilio should send this host's incoming messages and delivery updates. */
export const hookUrl = (accountId: string) => `${mainOrigin()}/api/whatsapp/hook/${accountId}`;
export const statusUrl = (accountId: string) => `${mainOrigin()}/api/whatsapp/status/${accountId}`;

const API = () => process.env.TWILIO_API_BASE || "https://api.twilio.com"; // override is for tests only
const CONTENT = () => process.env.TWILIO_CONTENT_BASE || "https://content.twilio.com";
const auth = (c: { sid: string; token: string }) => "Basic " + Buffer.from(`${c.sid}:${c.token}`).toString("base64");

/** Checks the Account SID and auth token work, before saving them. */
export async function checkTwilio(c: { sid: string; token: string }) {
  let res: Response;
  try { res = await fetch(`${API()}/2010-04-01/Accounts/${encodeURIComponent(c.sid)}.json`, { headers: { Authorization: auth(c) }, signal: AbortSignal.timeout(10000) }); }
  catch { throw new HttpError(502, "Couldn't reach Twilio. Try again in a minute."); }
  if (res.status === 401 || res.status === 403 || res.status === 404) throw new HttpError(400, "Twilio didn't accept that Account SID and auth token. Copy them again from the Twilio Console home page.");
  if (!res.ok) throw new HttpError(502, `Twilio said no (${res.status}). Try again in a minute.`);
}

/* ---------- checking a request really came from Twilio ---------- */

/** Twilio signs each webhook: HMAC-SHA1 of the URL plus every form field (sorted), keyed with the auth token. */
export function twilioSignatureOk(token: string, url: string, params: Record<string, string>, signature: string) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const want = createHmac("sha1", token).update(data, "utf8").digest("base64");
  const a = Buffer.from(want), b = Buffer.from(signature || "");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Reads and verifies a Twilio webhook for this account. Returns the form fields and the account, or throws 403. */
export async function verifiedHook(req: Request, accountId: string, path: string) {
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) throw new HttpError(404, "Not found.");
  const a = await getAccount(accountId);
  const c = waCreds(a);
  if (!a || !c) throw new HttpError(404, "WhatsApp isn't connected for this account.");
  const form = await req.formData().catch(() => null);
  if (!form) throw new HttpError(400, "Bad request.");
  const params: Record<string, string> = {};
  form.forEach((v, k) => { if (typeof v === "string") params[k] = v; });
  const sig = req.headers.get("x-twilio-signature") || "";
  // The address Twilio called: the main site address, or the one this request arrived at (behind Vercel's proxy).
  const u = new URL(req.url);
  const proto = (req.headers.get("x-forwarded-proto") || u.protocol.replace(":", "")).split(",")[0].trim();
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || u.host).split(",")[0].trim();
  const candidates = new Set([`${mainOrigin()}${path}`, `${proto}://${host}${path}`, `${proto}://${host}${path}${u.search}`]);
  const fail = async (why: "signature" | "wrong_account") => {
    // Shows in Vercel's logs and on the Settings page, so a wrong token or account is easy to spot. Never logs secrets.
    console.warn(`WhatsApp webhook rejected for account ${accountId}: ${why === "signature" ? "signature didn't match the saved auth token" : "message came from a different Twilio account"}`);
    await noteHook(accountId, why);
    throw new HttpError(403, why === "signature" ? "Signature check failed." : "Wrong Twilio account.");
  };
  if (![...candidates].some((url) => twilioSignatureOk(c.token, url, params, sig))) await fail("signature");
  if (params.AccountSid && params.AccountSid !== c.sid) await fail("wrong_account");
  const to = e164((params.To || "").replace(/^whatsapp:/, ""));
  if (to && to !== c.number) {
    console.warn(`WhatsApp number mismatch for account ${accountId}: messages arrive at ${to} but replies are sent from ${c.number}`);
    await noteHook(accountId, `number:${to}`);
  } else await noteHook(accountId, "ok");
  return { account: a, creds: c, params };
}

async function noteHook(accountId: string, result: string) {
  try { const s = await db(); await s`update accounts set wa_last_hook_at = now(), wa_last_hook = ${result} where id = ${accountId}`; } catch { /* only a status note */ }
}

/* ---------- pointing Twilio at TrustiHost ---------- */

const MESSAGING = () => process.env.TWILIO_MESSAGING_BASE || "https://messaging.twilio.com"; // override is for tests only
export type LinkResult = { ok: boolean; done: string[]; problem?: string };

/**
 * Tells Twilio to send this WhatsApp number's incoming messages to TrustiHost, so the host doesn't have to find the
 * right screen in Twilio. Sets the sender's webhook, and if the number is in a Messaging Service that drops incoming
 * messages, makes that service use the number's own webhook. Never changes a service that already sends elsewhere.
 */
export async function linkTwilio(accountId: string): Promise<LinkResult> {
  const { creds: c } = await requireWhatsApp(accountId);
  const H = { Authorization: auth(c) };
  const want = hookUrl(accountId);
  const done: string[] = [];
  const get = async <T>(url: string): Promise<T | null> => {
    const r = await fetch(url, { headers: H, signal: AbortSignal.timeout(12000) }).catch(() => null);
    return r && r.ok ? (await r.json().catch(() => null)) as T : null;
  };
  // 1. Find the WhatsApp sender for this number.
  type Sender = { sid: string; sender_id: string; status?: string; webhook?: { callback_url?: string | null; callback_method?: string | null } };
  let sender: Sender | undefined;
  let url: string | null = `${MESSAGING()}/v2/Channels/Senders?Channel=whatsapp&PageSize=100`;
  for (let i = 0; url && i < 5 && !sender; i++) {
    const d: { senders?: Sender[]; meta?: { next_page_url?: string | null } } | null = await get(url);
    if (!d) return { ok: false, done, problem: "Twilio didn't let TrustiHost read your WhatsApp senders. Set the address by hand (steps below)." };
    sender = d.senders?.find((x) => x.sender_id?.replace(/^whatsapp:/, "") === c.number);
    url = d.meta?.next_page_url && d.meta.next_page_url.startsWith(MESSAGING()) ? d.meta.next_page_url : null;
  }
  if (!sender) return { ok: false, done, problem: `Twilio has no WhatsApp sender for ${c.number} on this account. Check the number, and that the Account SID is the account the WhatsApp sender is in (not a different or sub-account).` };
  // 2. Point its incoming messages at TrustiHost.
  if (sender.webhook?.callback_url === want && (sender.webhook.callback_method ?? "POST").toUpperCase() === "POST") done.push("Your WhatsApp number already sends messages to TrustiHost.");
  else {
    const r = await fetch(`${MESSAGING()}/v2/Channels/Senders/${encodeURIComponent(sender.sid)}`, {
      method: "POST", headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({ webhook: { callback_url: want, callback_method: "POST" } }), signal: AbortSignal.timeout(12000),
    }).catch(() => null);
    const after: Sender | null = r && r.ok ? await get(`${MESSAGING()}/v2/Channels/Senders/${encodeURIComponent(sender.sid)}`) : null;
    if (after?.webhook?.callback_url !== want) return { ok: false, done, problem: "Twilio didn't accept the change to your WhatsApp sender. Set the address by hand (steps below)." };
    done.push(`Your WhatsApp number now sends incoming messages to TrustiHost${sender.webhook?.callback_url ? " (it was sending them somewhere else before)" : ""}.`);
  }
  // 3. A Messaging Service that holds the number decides where incoming messages go, unless it defers to the number.
  type Service = { sid: string; friendly_name: string; inbound_request_url: string | null; use_inbound_webhook_on_number: boolean };
  const services = (await get<{ services?: Service[] }>(`${MESSAGING()}/v1/Services?PageSize=50`))?.services ?? [];
  for (const sv of services) {
    if (sv.use_inbound_webhook_on_number || sv.inbound_request_url === want) continue;
    const cs = (await get<{ senders?: { sender: string }[] }>(`${MESSAGING()}/v1/Services/${sv.sid}/ChannelSenders?PageSize=100`))?.senders ?? [];
    if (!cs.some((x) => x.sender?.replace(/^whatsapp:/, "") === c.number)) continue;
    if (sv.inbound_request_url) return { ok: false, done, problem: `Your number is in the Twilio Messaging Service "${sv.friendly_name}", which sends incoming messages to another address. In Twilio, open Messaging → Services → ${sv.friendly_name} → Integration, and choose "Defer to sender's webhook".` };
    const r = await fetch(`${MESSAGING()}/v1/Services/${sv.sid}`, {
      method: "POST", headers: { ...H, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ UseInboundWebhookOnNumber: "true" }), signal: AbortSignal.timeout(12000),
    }).catch(() => null);
    if (!r || !r.ok) return { ok: false, done, problem: `Your number is in the Twilio Messaging Service "${sv.friendly_name}", which drops incoming messages. In Twilio, open Messaging → Services → ${sv.friendly_name} → Integration, and choose "Defer to sender's webhook".` };
    done.push(`Your Messaging Service "${sv.friendly_name}" now passes incoming messages on instead of dropping them.`);
  }
  return { ok: true, done };
}

/* ---------- receiving ---------- */

const bare = (v: string | undefined) => e164((v || "").replace(/^whatsapp:/, ""));

/** Guesses which home a guest is staying at from their phone number (maintenance reports and booking-site messages). */
async function guessProperty(t: Sql, phone: string): Promise<string | null> {
  const digits = phone.replace(/\D/g, "").slice(-10);
  if (digits.length < 9) return null;
  try {
    const [i] = await t<{ property_id: string }[]>`select property_id::text from issues
      where regexp_replace(guest_phone, '\\D', '', 'g') like ${"%" + digits} order by created_at desc limit 1`;
    if (i) return i.property_id;
  } catch { /* no reports table yet */ }
  try {
    const [h] = await t<{ property_id: string }[]>`select property_id::text from inbox_threads
      where property_id is not null and regexp_replace(coalesce(guest_phone, ''), '\\D', '', 'g') like ${"%" + digits} order by check_in desc nulls last limit 1`;
    if (h) return h.property_id;
  } catch { /* no inbox for this host */ }
  return null;
}

/** Saves a guest's WhatsApp message and lets the host team know. */
export async function receive(accountId: string, p: Record<string, string>) {
  const from = bare(p.From);
  if (!from || !p.MessageSid) return;
  const t = await waDb(accountId);
  const n = Math.min(10, Number(p.NumMedia) || 0);
  const media = Array.from({ length: n }, (_, i) => ({ url: p[`MediaUrl${i}`], type: p[`MediaContentType${i}`] || "" }))
    .filter((m) => typeof m.url === "string" && /^https:\/\/([a-z0-9-]+\.)*twilio\.com\//.test(m.url));
  // Location pins and button replies come without a body.
  const body = (p.Body || (p.Latitude && p.Longitude ? `📍 Shared a location: https://maps.google.com/?q=${p.Latitude},${p.Longitude}` : "") || p.ButtonText || "").slice(0, 4000);
  const preview = body || (media.length ? (media[0].type.startsWith("image/") ? "📷 Photo" : media[0].type.startsWith("video/") ? "🎥 Video" : media[0].type.startsWith("audio/") ? "🎤 Voice message" : "📎 File") : "");
  const name = (p.ProfileName || "").slice(0, 120);
  const [th] = await t<{ id: string; property_id: string | null; inserted: boolean }[]>`
    insert into wa_threads (phone, name) values (${from}, ${name}) on conflict (phone) do update set name = case when excluded.name <> '' then excluded.name else wa_threads.name end
    returning id, property_id::text, (xmax = 0) as inserted`;
  const [m] = await t<{ id: string }[]>`insert into wa_messages (thread_id, sid, incoming, body, media, status)
    values (${th.id}, ${p.MessageSid}, true, ${body}, ${t.json(media)}, 'received') on conflict (sid) do nothing returning id`;
  if (!m) return; // Twilio retried a message we already have
  await t`update wa_threads set last_message_at = now(), last_inbound_at = now(), last_preview = ${preview.slice(0, 200)}, last_incoming = true, archived = false where id = ${th.id}`;
  let propertyName: string | null = null;
  let pid = th.property_id;
  if (!pid) { pid = await guessProperty(t, from); if (pid) await t`update wa_threads set property_id = ${pid} where id = ${th.id}`; }
  if (pid) { const s = await db(); const [pr] = await s<{ name: string }[]>`select name from properties where id = ${pid} and account_id = ${accountId}`; propertyName = pr?.name ?? null; }
  const who = name || from;
  await send(accountId, await hostsOf(accountId), {
    kind: "whatsapp_message", title: `${who} on WhatsApp${propertyName ? ` · ${propertyName}` : ""}`, body: preview, url: `/whatsapp?c=${th.id}`,
  });
}

/** Delivery updates for messages the team sent (sent, delivered, read, failed). */
export async function statusUpdate(accountId: string, p: Record<string, string>) {
  if (!p.MessageSid || !p.MessageStatus) return;
  const t = await waDb(accountId);
  const order = ["queued", "sending", "sent", "delivered", "read"];
  const [cur] = await t<{ status: string | null }[]>`select status from wa_messages where sid = ${p.MessageSid}`;
  if (!cur) return;
  const next = p.MessageStatus;
  // Updates can arrive out of order: never step back from "read" to "delivered".
  if (order.includes(next) && order.indexOf(next) < order.indexOf(cur.status ?? "")) return;
  await t`update wa_messages set status = ${next}, error = ${p.ErrorCode ? errorText(p.ErrorCode) : null} where sid = ${p.MessageSid}`;
}

export function errorText(code: string | number) {
  const c = String(code);
  if (c === "63016") return "Not delivered: it's been more than 24 hours since the guest last wrote, so WhatsApp only allows an approved template.";
  if (c === "63003" || c === "63024") return "Not delivered: this number isn't on WhatsApp.";
  if (c === "63007") return "Not delivered: Twilio has no WhatsApp sender for the number saved in Settings.";
  if (c === "63018") return "Not delivered: too many messages too fast. Try again shortly.";
  if (c === "63032") return "Not delivered: the guest has blocked messages from this business.";
  return `Not delivered (WhatsApp error ${c}).`;
}

/* ---------- sending ---------- */

export const WINDOW_MS = 24 * 60 * 60 * 1000;
export const windowOpen = (lastInbound: Date | string | null | undefined) => !!lastInbound && Date.now() - new Date(lastInbound).getTime() < WINDOW_MS;

async function twilioSend(accountId: string, c: WaCreds, to: string, fields: Record<string, string>) {
  const res = await fetch(`${API()}/2010-04-01/Accounts/${encodeURIComponent(c.sid)}/Messages.json`, {
    method: "POST",
    headers: { Authorization: auth(c), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ From: `whatsapp:${c.number}`, To: `whatsapp:${to}`, StatusCallback: statusUrl(accountId), ...fields }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res) throw new HttpError(502, "Couldn't reach Twilio. Your message wasn't sent; try again.");
  const d = await res.json().catch(() => ({})) as { sid?: string; status?: string; code?: number; message?: string };
  if (!res.ok || !d.sid) {
    console.warn(`WhatsApp send failed for account ${accountId}: Twilio ${res.status} code ${d.code ?? "-"} ${d.message ?? ""}`.trim());
    if (d.code === 63016) throw new HttpError(409, errorText(63016));
    if (res.status === 401 || res.status === 403 || d.code === 20003) throw new HttpError(400, await whyRefused(c, d));
    if (d.code === 63007 || d.code === 21606 || d.code === 21212 || d.code === 21660)
      throw new HttpError(400, `Twilio can't send WhatsApp messages from ${c.number}, the number saved in Settings. Make sure it's exactly your WhatsApp sender's number in Twilio (Messaging → Senders → WhatsApp senders). (Twilio error ${d.code})`);
    if (d.code === 21211 || d.code === 21614) throw new HttpError(400, `That guest's number isn't a valid WhatsApp number. (Twilio error ${d.code})`);
    if (d.code === 21610) throw new HttpError(400, "This guest has opted out of your messages (they replied STOP).");
    if (d.code === 63030 || d.code === 63051 || d.code === 63049) throw new HttpError(400, `Meta paused or limited your WhatsApp business account. Check Twilio → Messaging → Senders → WhatsApp senders. (Twilio error ${d.code})`);
    throw new HttpError(502, `WhatsApp didn't accept the message${d.message ? `: ${d.message}` : "."}${d.code ? ` (Twilio error ${d.code})` : ""}`);
  }
  return { sid: d.sid, status: d.status || "queued" };
}

/**
 * Twilio refused to send with "not authorised". The same key works for receiving, so check the account itself and
 * say exactly what's wrong, including Twilio's own code, so the host (or support) can act on it.
 */
async function whyRefused(c: WaCreds, d: { code?: number; message?: string }) {
  const twilioSays = `Twilio says: ${d.message || "not authorised"}${d.code ? ` (error ${d.code})` : ""}.`;
  const r = await fetch(`${API()}/2010-04-01/Accounts/${encodeURIComponent(c.sid)}.json`, { headers: { Authorization: auth(c) }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!r) return `Twilio refused to send the message. ${twilioSays}`;
  if (r.status === 401 || r.status === 403) return `Twilio no longer accepts the Auth Token saved in TrustiHost (it may have been changed in Twilio). Copy the current Auth Token from the Twilio Console home page and save it in Settings → WhatsApp. ${twilioSays}`;
  const acc = await r.json().catch(() => ({})) as { status?: string; type?: string };
  console.warn(`WhatsApp send refused: account status ${acc.status ?? "?"}, type ${acc.type ?? "?"}, Twilio code ${d.code ?? "-"}`);
  if (acc.status && acc.status !== "active") return `Your Twilio account is ${acc.status}, so it can't send messages. Sign in to Twilio to reactivate it (often a billing or verification step). ${twilioSays}`;
  if (d.code === 20003 || d.code === 20005) return `Your Twilio key works, but Twilio blocked sending from this account. In Twilio, check Console → Account → General settings (and any "API key" or "Public Key Client Validation" security settings), and that the account has credit${acc.type === "Trial" ? " (it's a trial account: upgrade it to send WhatsApp messages)" : ""}. ${twilioSays}`;
  return `Twilio refused to send the message. ${twilioSays}`;
}

/** A free-form reply. Only allowed within 24 hours of the guest's last message (WhatsApp's rule). */
export async function sendText(accountId: string, threadId: string, text: string, staffName: string) {
  const { creds } = await requireWhatsApp(accountId);
  const t = await waDb(accountId);
  const [th] = await t<{ id: string; phone: string; last_inbound_at: Date | null }[]>`select id, phone, last_inbound_at from wa_threads where id = ${threadId}`;
  if (!th) throw new HttpError(404, "Conversation not found.");
  if (!windowOpen(th.last_inbound_at)) throw new HttpError(409, "It's been more than 24 hours since this guest last wrote, so WhatsApp only lets you send an approved template. Choose one below.");
  const r = await twilioSend(accountId, creds, th.phone, { Body: text });
  await record(t, th.id, r, text, staffName, null);
}

/** Sends an approved WhatsApp template (needed to start a chat, or after 24 hours of silence). */
export async function sendTemplate(accountId: string, target: { threadId?: string; phone?: string; name?: string }, contentSid: string, vars: Record<string, string>, staffName: string) {
  const { creds } = await requireWhatsApp(accountId);
  const tpl = (await templates(accountId)).find((x) => x.sid === contentSid);
  if (!tpl) throw new HttpError(400, "That template isn't approved for WhatsApp yet.");
  for (const k of tpl.variables) if (!vars[k]?.trim()) throw new HttpError(400, `Fill in {{${k}}} in the template.`);
  const t = await waDb(accountId);
  let th: { id: string; phone: string } | undefined;
  if (target.threadId) [th] = await t<{ id: string; phone: string }[]>`select id, phone from wa_threads where id = ${target.threadId}`;
  else {
    const phone = e164(target.phone);
    if (!phone) throw new HttpError(400, PHONE_HELP);
    [th] = await t<{ id: string; phone: string }[]>`insert into wa_threads (phone, name) values (${phone}, ${(target.name || "").trim().slice(0, 120)})
      on conflict (phone) do update set name = case when wa_threads.name = '' then excluded.name else wa_threads.name end returning id, phone`;
  }
  if (!th) throw new HttpError(404, "Conversation not found.");
  const clean: Record<string, string> = {};
  for (const k of tpl.variables) clean[k] = vars[k].trim().slice(0, 500);
  const r = await twilioSend(accountId, creds, th.phone, { ContentSid: contentSid, ...(tpl.variables.length ? { ContentVariables: JSON.stringify(clean) } : {}) });
  const body = tpl.body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => clean[k] ?? `{{${k}}}`);
  await record(t, th.id, r, body, staffName, tpl.name);
  return th.id;
}

async function record(t: Sql, threadId: string, r: { sid: string; status: string }, body: string, staffName: string, template: string | null, media: OutMedia[] = []) {
  await t`insert into wa_messages (thread_id, sid, incoming, body, media, status, sender, template) values (${threadId}, ${r.sid}, false, ${body}, ${t.json(media)}, ${r.status}, ${staffName}, ${template})
    on conflict (sid) do nothing`;
  const preview = body || (media[0] ? (media[0].type.startsWith("video/") ? "🎥 Video" : "📷 Photo") : "");
  await t`update wa_threads set last_message_at = now(), last_preview = ${preview.slice(0, 200)}, last_incoming = false, seen_at = now() where id = ${threadId}`;
}

/* ---------- photos and videos the team sends ---------- */

type OutMedia = { file: string; type: string };
export const WA_PHOTO_TYPES = ["image/jpeg", "image/png"];
export const WA_VIDEO_TYPES = ["video/mp4", "video/3gpp", "video/quicktime", "video/x-m4v"];
export const WA_MAX_PHOTO = 5 * 1024 * 1024;   // WhatsApp's limit for pictures
export const WA_MAX_VIDEO = 16 * 1024 * 1024;  // and for videos
export const WA_MAX_DIRECT = 4 * 1024 * 1024;  // what fits through a normal upload without Blob storage

/** WhatsApp only plays MP4 (H.264) and 3GPP. iPhone videos are usually H.264 in a .mov box, which WhatsApp accepts when labelled MP4. */
const sendType = (mime: string) => (mime === "video/quicktime" || mime === "video/x-m4v" ? "video/mp4" : mime);

function fileSig(id: string, accountId: string) {
  const k = process.env.SESSION_SECRET;
  if (!k) throw new Error("SESSION_SECRET is not set");
  return createHmac("sha256", k).update(`wa-file:${accountId}:${id}`).digest("base64url").slice(0, 32);
}
export function fileSigOk(id: string, accountId: string, sig: string) {
  const want = fileSig(id, accountId);
  return sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
/** A link only Twilio (and the team) gets, so WhatsApp can collect the file. */
const fileLink = (id: string, accountId: string) => `${mainOrigin()}/api/whatsapp/file/${id}?a=${accountId}&sig=${fileSig(id, accountId)}`;

/** Saves a photo or short video the team picked, ready to send. */
export async function saveFile(accountId: string, threadId: string, f: { mime: string; data?: Buffer; blobUrl?: string; blobAccess?: string; size: number }) {
  const t = await waDb(accountId);
  const [r] = await t<{ id: string }[]>`insert into wa_files (thread_id, mime, data, blob_url, blob_access, size)
    values (${threadId}, ${f.mime}, ${f.data ?? null}, ${f.blobUrl ?? null}, ${f.blobAccess ?? null}, ${f.size}) returning id`;
  return r.id;
}

/** Reads a file the team sent, for Twilio or the chat. Supports byte ranges so videos play and seek on iPhone and iPad. */
export async function readFile(accountId: string, id: string, range: string | null): Promise<Response> {
  const t = await waDb(accountId);
  const [f] = await t<{ mime: string; data: Buffer | null; blob_url: string | null; blob_access: string | null; size: string }[]>`
    select mime, data, blob_url, blob_access, size from wa_files where id = ${id}`;
  if (!f) throw new HttpError(404, "File not found.");
  const type = sendType(f.mime);
  const base = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" };
  if (f.blob_url) {
    if (f.blob_access === "public") return Response.redirect(f.blob_url, 302);
    const r = await blobGet(f.blob_url, { access: "private", headers: range ? { range } : undefined }).catch(() => null);
    if (!r || r.statusCode !== 200) throw new HttpError(404, "File not found.");
    const h = new Headers(base);
    for (const k of ["content-length", "content-range", "etag"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
    return new Response(r.stream, { status: h.has("content-range") ? 206 : 200, headers: h });
  }
  const data = f.data ?? Buffer.alloc(0);
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, data.length - Number(m[2]));
    let end = m[1] && m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1;
    if (start >= data.length || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${data.length}` } });
    start = Math.max(0, start); end = Math.max(start, end);
    return new Response(new Uint8Array(data.subarray(start, end + 1)), { status: 206, headers: { ...base, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${data.length}` } });
  }
  return new Response(new Uint8Array(data), { headers: { ...base, "Content-Length": String(data.length) } });
}

/**
 * Sends photos or videos, one WhatsApp message each (WhatsApp allows one per message). The caption goes with the
 * first. Only within 24 hours of the guest's last message, like any free-form reply.
 */
export async function sendMedia(accountId: string, threadId: string, fileIds: string[], caption: string, staffName: string) {
  const { creds } = await requireWhatsApp(accountId);
  const t = await waDb(accountId);
  const [th] = await t<{ id: string; phone: string; last_inbound_at: Date | null }[]>`select id, phone, last_inbound_at from wa_threads where id = ${threadId}`;
  if (!th) throw new HttpError(404, "Conversation not found.");
  if (!windowOpen(th.last_inbound_at)) throw new HttpError(409, "It's been more than 24 hours since this guest last wrote, so WhatsApp only lets you send an approved template. Photos and videos can be sent once they reply.");
  const files = await t<{ id: string; mime: string }[]>`select id, mime from wa_files where id = any(${fileIds}) and thread_id = ${threadId}`;
  const ordered = fileIds.map((id) => files.find((f) => f.id === id)).filter((f): f is { id: string; mime: string } => !!f);
  if (!ordered.length) throw new HttpError(400, "Add a photo or video first.");
  let sent = 0;
  for (const [i, f] of ordered.entries()) {
    const body = i === 0 ? caption : "";
    try {
      const r = await twilioSend(accountId, creds, th.phone, { MediaUrl: fileLink(f.id, accountId), ...(body ? { Body: body } : {}) });
      await record(t, th.id, r, body, staffName, null, [{ file: f.id, type: sendType(f.mime) }]);
      sent++;
    } catch (e) {
      if (sent) throw new HttpError(502, `${sent} of ${ordered.length} sent. The rest didn't go: ${(e as Error).message}`);
      throw e;
    }
  }
  return sent;
}

/* ---------- who's who ---------- */

/** The team's picture for this contact, if they added one. */
export async function contactPhoto(accountId: string, threadId: string) {
  const t = await waDb(accountId);
  const [r] = await t<{ photo: Buffer | null; photo_mime: string | null }[]>`select photo, photo_mime from wa_threads where id = ${threadId}`;
  return r?.photo && r.photo_mime ? { data: r.photo, mime: r.photo_mime } : null;
}
export async function setContactPhoto(accountId: string, threadId: string, p: { mime: string; data: Buffer } | null) {
  const t = await waDb(accountId);
  const r = await t`update wa_threads set photo = ${p?.data ?? null}, photo_mime = ${p?.mime ?? null}, photo_at = ${p ? new Date() : null} where id = ${threadId}`;
  if (!r.count) throw new HttpError(404, "Conversation not found.");
}

/**
 * Guests booked through Airbnb, Booking.com or Vrbo have a name and profile picture there. WhatsApp doesn't share
 * profile pictures with businesses, so match the guest by phone number and borrow those.
 */
export async function bookingFaces(t: Sql, phones: string[]): Promise<Map<string, { name: string | null; picture: string | null }>> {
  const out = new Map<string, { name: string | null; picture: string | null }>();
  const tails = [...new Set(phones.map((p) => p.replace(/\D/g, "").slice(-10)).filter((d) => d.length >= 9))];
  if (!tails.length) return out;
  try {
    const [{ ok }] = await t<{ ok: boolean }[]>`select to_regclass('inbox_threads') is not null as ok`;
    if (!ok) return out;
    const rows = await t<{ tail: string; guest_name: string | null; guest_picture: string | null }[]>`
      select distinct on (tail) tail, guest_name, guest_picture from (
        select right(regexp_replace(coalesce(guest_phone, ''), '\\D', '', 'g'), 10) as tail, guest_name, guest_picture, check_in, last_message_at
        from inbox_threads where guest_phone is not null and guest_phone <> ''
      ) x where tail = any(${tails})
      order by tail, (guest_picture is not null) desc, check_in desc nulls last, last_message_at desc nulls last`;
    const byTail = new Map(rows.map((r) => [r.tail, r]));
    for (const p of phones) {
      const r = byTail.get(p.replace(/\D/g, "").slice(-10));
      if (r) out.set(p, { name: r.guest_name, picture: r.guest_picture && /^https:\/\//.test(r.guest_picture) ? r.guest_picture : null });
    }
  } catch { /* no booking inbox for this host */ }
  return out;
}

/* ---------- approved templates ---------- */

export type Template = { sid: string; name: string; body: string; variables: string[]; category: string | null };
const cache = new Map<string, { at: number; list: Template[] }>();

/** The host's WhatsApp templates that Meta has approved (made in Twilio → Messaging → Content Template Builder). */
export async function templates(accountId: string, fresh = false): Promise<Template[]> {
  const hit = cache.get(accountId);
  if (hit && !fresh && Date.now() - hit.at < 5 * 60_000) return hit.list;
  const { creds } = await requireWhatsApp(accountId);
  const list: Template[] = [];
  let url: string | null = `${CONTENT()}/v1/ContentAndApprovals?PageSize=100`;
  for (let page = 0; url && page < 5; page++) {
    const res: Response | null = await fetch(url, { headers: { Authorization: auth(creds) }, signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!res || !res.ok) break;
    type Item = { sid: string; friendly_name: string; types?: Record<string, { body?: string }>; variables?: Record<string, string>; approval_requests?: { status?: string; category?: string } };
    const d = await res.json().catch(() => ({})) as { contents?: Item[]; meta?: { next_page_url?: string | null } };
    for (const x of d.contents ?? []) {
      if ((x.approval_requests?.status || "").toLowerCase() !== "approved") continue;
      const body = Object.values(x.types ?? {}).map((v) => v?.body).find((b) => typeof b === "string") ?? "";
      const vars = [...new Set([...Object.keys(x.variables ?? {}), ...[...body.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1])])].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
      list.push({ sid: x.sid, name: x.friendly_name, body, variables: vars, category: x.approval_requests?.category ?? null });
    }
    url = d.meta?.next_page_url ?? null;
    if (url && !url.startsWith(CONTENT())) url = null;
  }
  cache.set(accountId, { at: Date.now(), list });
  return list;
}

/* ---------- photos and files guests send ---------- */

/** Fetches a guest's photo/file from Twilio with the host's key, so the team can see it without signing in to Twilio. */
export async function fetchMedia(accountId: string, messageId: string, index: number): Promise<{ file: string } | { file?: undefined; body: ReadableStream<Uint8Array> | null; type: string }> {
  const { creds } = await requireWhatsApp(accountId);
  const t = await waDb(accountId);
  const [m] = await t<{ media: { url?: string; file?: string; type: string }[] }[]>`select media from wa_messages where id = ${messageId}`;
  const item = m?.media?.[index];
  if (item?.file) return { file: item.file as string };
  if (!item || !item.url || !/^https:\/\/([a-z0-9-]+\.)*twilio\.com\//.test(item.url)) throw new HttpError(404, "File not found.");
  const res = await fetch(item.url, { headers: { Authorization: auth(creds) }, signal: AbortSignal.timeout(20000) }).catch(() => null);
  if (!res || !res.ok) throw new HttpError(502, "Couldn't load that file from WhatsApp.");
  return { body: res.body, type: item.type || res.headers.get("content-type") || "application/octet-stream" };
}

export async function unreadWhatsApp(accountId: string) {
  const a = await getAccount(accountId);
  if (!waConnected(a)) return 0;
  const t = await waDb(accountId);
  return (await t<{ n: number }[]>`select count(*)::int as n from wa_threads where not archived and last_incoming and (seen_at is null or seen_at < last_message_at)`)[0].n;
}
