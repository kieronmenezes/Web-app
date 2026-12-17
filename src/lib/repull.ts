import { after } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import { slugify } from "./http";
import { HttpError } from "./auth";
import { decrypt, encrypt } from "./crypto";
import { getAccount, paidForBookingSites, syncQuantity, type Account } from "./billing";
import { accountProperties, channelDb } from "./channels";
import { fillProfile, looksLikeImage, pdb, rawProfile } from "./property-profile-server";
import { hostsOf, send } from "./notifications";
import { mainOrigin } from "./domains";
import { homeClosures, plans as bestPlans, watchCancellations } from "./best-bookings";

/**
 * Repull (api.repull.dev): the connection behind "Booking sites" (Airbnb, Booking.com, Vrbo, Plum Guide).
 * Hosts never see it. TrustiHost holds one platform key (REPULL_API_KEY, or the key saved on TrustiHost's own
 * account) and each host gets their own Repull sub-workspace, opened the first time they connect a site and
 * addressed with the X-Workspace-Id header, so one host's data is never visible to another.
 * TrustiHost's own account uses the main workspace. Hosts who saved their own key earlier keep using it.
 *
 * What we do with it:
 *  - Connect: send the host straight to Airbnb's / Booking.com's sign-in (or the one-site page for Vrbo etc.).
 *  - Listings: each Repull listing becomes (or is linked to) a property, filling empty details only.
 *  - Reservations: imported into the calendar with guest name, email, phone, guests and price.
 *  - Photos: copied into TrustiHost (see importRepullPhotos).
 *  - Messages: the Unified Inbox reads and replies through Repull (see lib/inbox).
 *  - Calendar: stays booked in TrustiHost (direct, website, other sites) are sent to Repull as blocked nights,
 *    which Repull passes on to Airbnb, Booking.com and Vrbo (see pushCalendar).
 *  - Updates: Repull calls the host's private link when something changes; we then re-read from the API
 *    (we never trust what the call itself says), and a 30-minute check catches anything missed.
 */

const API = (process.env.REPULL_API_BASE || "https://api.repull.dev").replace(/\/$/, ""); // REPULL_API_BASE is only for tests
const ENV_NAMES = ["REPULL_API_KEY", "REPULL_KEY", "REPULL_SECRET_KEY", "REPULL_TOKEN"];
const HOOK_EVENTS = ["reservation.created", "reservation.updated", "reservation.cancelled", "reservation.request.created", "reservation.request.updated",
  "reservation.alteration.created", "reservation.alteration.responded",
  "reservation.message.received", "reservation.message.sent", "reservation.message.updated", "conversation.message.status_changed", "inquiry.created", "inquiry.updated", "review.created", "review.responded",
  "listing.created", "listing.updated", "listing.deleted", "listing.suspended", "listing.reactivated",
  "account.created", "account.disconnected", "account.import.completed", "account.units.added", "connect.session.completed"];
/** Stored before the webhook id so an older webhook (fewer events) is replaced with the current list. */
const HOOK_V = "v4:";

/** Booking-site amenity names → TrustiHost's amenity list. Anything unmatched goes in "Anything else". */
export const AMENITIES: [RegExp, string][] = [
  [/wi-?fi|wireless|internet/i, "Wi-Fi"], [/workspace|laptop/i, "Dedicated workspace"], [/netflix|streaming|amazon prime|disney/i, "Streaming apps"], [/\btv\b|television/i, "TV"],
  [/^kitchen|kitchenette/i, "Kitchen"], [/oven/i, "Oven"], [/stove|hob|cooktop/i, "Hob"], [/microwave/i, "Microwave"], [/dishwasher/i, "Dishwasher"],
  [/refrigerator|fridge/i, "Fridge"], [/freezer/i, "Freezer"], [/coffee|espresso|nespresso/i, "Coffee machine"], [/kettle/i, "Kettle"], [/toaster/i, "Toaster"],
  [/^(?!.*dish).*washer|washing machine/i, "Washing machine"], [/^(?!.*hair).*dryer|tumble/i, "Tumble dryer"], [/hair ?dryer/i, "Hair dryer"], [/\biron/i, "Iron"],
  [/heating/i, "Heating"], [/air condition/i, "Air conditioning"], [/linen|bed sheets/i, "Bed linen"], [/towel/i, "Towels"], [/shampoo|toiletries|essentials/i, "Toiletries"],
  [/crib|cot\b|pack ?n ?play|travel cot/i, "Cot"], [/high ?chair/i, "High chair"], [/free (street )?parking|parking on premises|free parking/i, "Free parking"],
  [/paid parking/i, "Paid parking"], [/ev charger|electric vehicle/i, "EV charger"], [/garden|backyard|yard/i, "Garden"], [/balcony|terrace|patio/i, "Balcony or terrace"],
  [/elevator|lift/i, "Lift"], [/gym|fitness/i, "Gym"], [/pool/i, "Pool"], [/hot ?tub|jacuzzi|spa bath/i, "Hot tub"], [/bbq|barbecue|grill/i, "BBQ"],
  [/smoke (detector|alarm)/i, "Smoke alarm"], [/carbon monoxide/i, "Carbon monoxide alarm"], [/fire extinguisher/i, "Fire extinguisher"], [/first aid/i, "First aid kit"],
  [/step-free|wheelchair|no stairs/i, "Step-free access"],
];

/** A key plus, for hosts on the platform key, their own sub-workspace. */
export type Cred = { key: string; ws: string | null };
const envKey = () => ENV_NAMES.map((n) => process.env[n]?.trim()).find(Boolean);

/** Which Repull key TrustiHost is using, shown masked (first 8 and last 4 characters only) so the owner can match it. */
export async function keyInfo(): Promise<{ source: string; hint: string; style: "new" | "older" } | null> {
  const name = ENV_NAMES.find((n) => process.env[n]?.trim());
  const key = await platformKey();
  if (!key) return null;
  const hint = key.length > 16 ? `${key.slice(0, 8)}…${key.slice(-4)}` : `…${key.slice(-4)}`;
  return { source: name ? `Vercel setting ${name}` : "saved in TrustiHost (Integrations)", hint, style: key.startsWith("sk_live_") || key.startsWith("sk_test_") ? "new" : "older" };
}

let ownerKey: { at: number; key: string | undefined } | null = null;
/** TrustiHost's platform key: the environment's, else the one saved on TrustiHost's own account. */
export async function platformKey(): Promise<string | undefined> {
  const env = envKey();
  if (env) return env;
  if (ownerKey && Date.now() - ownerKey.at < 60_000) return ownerKey.key;
  const s = await db();
  const [o] = await s<{ k: string | null }[]>`select repull_api_key_enc as k from accounts where is_owner and repull_api_key_enc is not null order by created_at limit 1`;
  ownerKey = { at: Date.now(), key: decrypt(o?.k)?.trim() || undefined };
  return ownerKey.key;
}

/** How to reach Repull for this host, or undefined when they haven't connected a booking site yet. */
/**
 * Keeps each Repull key under its limit (600 requests a minute): at most ~8 requests a second from this server, and
 * after a "too many requests" everything on that key waits until Repull says to try again.
 */
const sent = new Map<string, number[]>();
const busyUntil = new Map<string, number>();
async function pace(key: string) {
  for (;;) {
    const now = Date.now();
    const hold = (busyUntil.get(key) ?? 0) - now;
    if (hold > 0) { await new Promise((r) => setTimeout(r, hold)); continue; }
    const recent = (sent.get(key) ?? []).filter((t) => now - t < 1000);
    if (recent.length < 8) { recent.push(now); sent.set(key, recent); return; }
    await new Promise((r) => setTimeout(r, 1000 - (now - recent[0]) + 5));
  }
}

export async function repullCred(a?: Account | null): Promise<Cred | undefined> {
  const own = decrypt(a?.repull_api_key_enc)?.trim();
  if (own) return { key: own, ws: null }; // a host who saved their own key earlier
  if (!a) return undefined;
  if (a.is_owner) { const k = await platformKey(); return k ? { key: k, ws: null } : undefined; }
  if (!a.repull_workspace_id) return undefined; // never fall back to the main workspace: that's TrustiHost's own data
  const k = await platformKey();
  return k ? { key: k, ws: a.repull_workspace_id } : undefined;
}
/** Has this host got booking sites connected (so imports, calendar and inbox can run)? */
export const repullConfigured = (a?: Account | null) => !!(decrypt(a?.repull_api_key_enc)?.trim() || (a?.is_owner && envKey()) || a?.repull_workspace_id);
/** Can hosts connect booking sites at all (TrustiHost has a platform key)? */
export const repullAvailable = async () => !!(await platformKey());
/** TrustiHost's own account running on the environment's key (no key saved in the app). */
export const repullFromEnv = (a?: Account | null) => !!a?.is_owner && !decrypt(a?.repull_api_key_enc) && !!envKey();

type Query = Record<string, string | number | boolean | undefined>;

/** One call to the Repull API. Retries briefly when Repull is busy. */
/**
 * TrustiHost never changes a listing's own settings on a booking site (instant book or request to book, minimum
 * stay, prices, rules, descriptions), except nightly prices for listings where the host switched on Dynamic Pricing
 * with "Send to booking sites" (see lib/pricing), and the photo order, cover and captions when the host sends them from
 * Trusti Agent's Photo Agent (see lib/photo-agent). The only writes allowed are: connecting and disconnecting sites, webhooks,
 * guest messages, accepting or declining a booking request, review replies, and opening or closing calendar nights. Anything else is
 * refused here, before it reaches Repull, so no future change can switch a host's settings by accident.
 */
const WRITES = [/^\/v1\/listings\/status$/, /^\/v1\/connect(\/|$)/, /^\/v1\/webhooks(\/|$)/, /^\/v1\/conversations\//, /^\/v1\/reviews\//, /^\/v1\/reservations\/[^/]+\/(accept|decline)$/, /^\/v1\/availability\/[^/]+$/];
function guardWrite(method: string, path: string, body: unknown, priceWrite = false, photoWrite = false) {
  if (method === "GET" || method === "HEAD") return;
  const p = path.split("?")[0];
  // Trusti Agent → Photo Agent, after the host pressed Send: reorder, set the cover, change a caption. Never delete or upload.
  if (photoWrite && /^\/v1\/channels\/airbnb\/listings\/[^/]+\/photos(\/order|\/cover)?$/.test(p)) {
    const b = (body ?? {}) as Record<string, unknown>;
    const keys = Object.keys(b);
    const ok = (method === "PUT" && p.endsWith("/order") && keys.length === 1 && Array.isArray(b.photo_ids) && b.photo_ids.every((x) => typeof x === "string"))
      || (method === "PUT" && p.endsWith("/cover") && keys.length === 1 && typeof b.photo_id === "string")
      || (method === "PATCH" && p.endsWith("/photos") && keys.every((k) => k === "photo_id" || k === "caption") && typeof b.photo_id === "string" && (typeof b.caption === "string" || b.caption === null));
    if (!ok) throw new HttpError(403, "The Photo Agent only reorders photos, sets the cover and changes captions.");
    return;
  }
  // Airbnb's own calendar, when a night TrustiHost closed through Repull still shows open there: open/closed only.
  if (/^\/v1\/channels\/airbnb\/listings\/[^/]+\/availability$/.test(p)) {
    const b = (body ?? {}) as Record<string, unknown>;
    const ops = b.operations;
    const ok = method === "PUT" && b.type === "calendar" && Object.keys(b).every((k) => k === "type" || k === "operations") && Array.isArray(ops) && ops.length > 0
      && ops.every((o) => !!o && typeof o === "object" && Object.keys(o).every((k) => k === "dates" || k === "availability")
        && Array.isArray((o as { dates?: unknown }).dates) && ((o as { dates: unknown[] }).dates).every((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))
        && ["available", "unavailable"].includes(String((o as { availability?: unknown }).availability)));
    if (!ok) throw new HttpError(403, "TrustiHost only opens and closes nights on the booking sites.");
    return;
  }
  // Bringing in listings the host has just created on the booking site (Repull's documented import, listings only).
  if (/^\/v1\/connections\/[^/]+\/imports$/.test(p)) {
    const b = (body ?? {}) as Record<string, unknown>;
    if (method === "POST" && b.scope === "listings" && Object.keys(b).length === 1) return;
    throw new HttpError(403, "TrustiHost only asks the booking sites for new listings here.");
  }
  // Switching Airbnb sync on for a listing that's already live (Repull's documented fix for listing_not_api_connected):
  // "relist" sends no content, and the TrustiHost team presses it themselves.
  if (/^\/v1\/channels\/airbnb\/listings\/[^/]+$/.test(p)) {
    const b = (body ?? {}) as Record<string, unknown>;
    const ok = method === "POST" && b.action === "relist" && Object.keys(b).every((k) => k === "action" || k === "airbnbConnectionId")
      && (typeof b.airbnbConnectionId === "number" || typeof b.airbnbConnectionId === "string");
    if (!ok) throw new HttpError(403, "TrustiHost only switches Airbnb sync on for a listing here.");
    return;
  }
  if (!WRITES.some((r) => r.test(p))) throw new HttpError(403, "TrustiHost doesn't change listing settings on the booking sites.");
  // Switching a listing on or off in Repull (what TrustiHost pays Repull for) never touches the booking site itself.
  if (p === "/v1/listings/status") {
    const b = body as { listingIds?: unknown; active?: unknown } | null;
    const ok = method === "POST" && !!b && typeof b === "object" && Object.keys(b).every((k) => k === "listingIds" || k === "active")
      && Array.isArray(b.listingIds) && typeof b.active === "boolean";
    if (!ok) throw new HttpError(403, "Only switching listings on or off is allowed here.");
  }
  // Calendar writes may only open or close nights: never minimum stay, price or booking mode.
  // Dynamic Pricing (only for listings the host switched it on for): nightly prices and nothing else.
  if (priceWrite && p.startsWith("/v1/availability/")) {
    const b = body as { dates?: unknown; price?: unknown; minNights?: unknown } | null;
    const ok = method === "PUT" && !!b && typeof b === "object" && Object.keys(b).every((k) => k === "dates" || k === "price" || k === "minNights")
      && Array.isArray(b.dates) && b.dates.every((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) && typeof b.price === "number" && b.price > 0
      && (b.minNights === undefined || (Number.isInteger(b.minNights) && (b.minNights as number) >= 1 && (b.minNights as number) <= 30));
    if (!ok) throw new HttpError(403, "Dynamic Pricing only sends nightly prices and minimum stays.");
    return;
  }
  if (p.startsWith("/v1/availability/")) {
    // Open/closed, or the check-in / check-out rules the host set on the calendar: nothing else.
    const b = body as Record<string, unknown> | null;
    const flags = ["available", "closedToArrival", "closedToDeparture"];
    const ok = method === "PUT" && !!b && typeof b === "object" && Object.keys(b).every((k) => k === "dates" || flags.includes(k)) && Array.isArray(b.dates)
      && b.dates.length > 0 && b.dates.every((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))
      && flags.some((k) => k in b) && flags.every((k) => !(k in b) || typeof b[k] === "boolean");
    if (!ok) throw new HttpError(403, "TrustiHost only opens and closes nights on the booking sites.");
  }
}

export async function repull<T>(cred: Cred | string, method: string, path: string, opts: { query?: Query; body?: unknown; headers?: Record<string, string>; priceWrite?: boolean; photoWrite?: boolean } = {}): Promise<T> {
  guardWrite(method.toUpperCase(), path, opts.body, !!opts.priceWrite, !!opts.photoWrite);
  const { key, ws } = typeof cred === "string" ? { key: cred, ws: null } : cred;
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  for (let attempt = 0; ; attempt++) {
    await pace(key);
    let res: Response;
    try {
      res = await fetch(url, {
        method, cache: "no-store", signal: AbortSignal.timeout(25_000),
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...(ws ? { "X-Workspace-Id": ws } : {}), ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}), ...opts.headers },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      if (attempt < 2) { await new Promise((r) => setTimeout(r, 500 * (attempt + 1))); continue; }
      throw new HttpError(502, "Couldn't reach the booking sites. Please try again in a minute.");
    }
    if (res.ok) { const t = await res.text(); return (t ? JSON.parse(t) : undefined) as T; }
    // Busy (Repull allows 600 requests a minute per key): wait as told and try again, a few times, before giving up.
    if ((res.status === 429 && attempt < 5) || (res.status >= 500 && attempt < 2)) {
      const wait = Number(res.headers.get("retry-after"));
      const ms = Number.isFinite(wait) && wait > 0 ? Math.min(wait, 10) * 1000 : 800 * (attempt + 1);
      if (res.status === 429) busyUntil.set(key, Date.now() + ms);
      await new Promise((r) => setTimeout(r, ms + Math.random() * 400));
      continue;
    }
    let detail = "", code = "";
    try {
      const j = (await res.json()) as { error?: { code?: string; message?: string; statusReason?: string } | string; message?: string; statusReason?: string };
      detail = (typeof j.error === "string" ? j.error : j.error?.statusReason || j.error?.message) || j.statusReason || j.message || "";
      code = typeof j.error === "object" ? j.error?.code ?? "" : "";
    } catch { /* not json */ }
    // Logged without the key or query values that could hold guest details: the path and the reason are enough to debug.
    detail = detail.replace(/repull(\.dev)?/gi, "the connection");
    console.warn(`repull ${ws ? `[ws ${ws}] ` : ""}${method} ${path} failed: ${res.status}${code ? ` ${code}` : ""}${detail ? ` - ${String(detail).slice(0, 200)}` : ""}`);
    if (res.status === 403 && /insufficient_access|reauth/i.test(code))
      throw new HttpError(403, "The Airbnb connection needs to be signed in again before TrustiHost can do this. Go to Integrations → Booking sites and tap “Sign in again”, then try once more.");
    if (res.status === 409) throw Object.assign(new HttpError(409, String(detail || "That has already changed on the booking site.").slice(0, 300)), { code });
    if (res.status === 401 || (res.status === 403 && !/inactive/i.test(code + detail)))
      throw new HttpError(400, "The booking-site connection isn't working right now. Please try again later, or contact TrustiHost support.");
    if (res.status === 403) throw new HttpError(403, String(detail || "This listing is inactive.").slice(0, 300));
    if (res.status === 422 && detail) throw Object.assign(new HttpError(422, String(detail).slice(0, 300)), { code });
    if (res.status === 429) throw Object.assign(new HttpError(503, "The booking sites are busy right now. Please try again in a minute."), { code: "rate_limited" });
    throw Object.assign(new HttpError(502, `The booking sites didn't accept that (status ${res.status})${detail ? `: ${String(detail).slice(0, 200)}` : "."}`), { code: code || (res.status === 404 ? "not_found" : "") });
  }
}

type Page<T> = { data?: T[]; pagination?: { nextCursor?: string | null; hasMore?: boolean } };
async function all<T>(key: Cred, path: string, query: Query = {}, max = 5000): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < Math.ceil(max / 100) + 1 && out.length < max; i++) {
    const page = await repull<Page<T>>(key, "GET", path, { query: { ...query, limit: 100, cursor } });
    out.push(...(page.data ?? []));
    cursor = page.pagination?.nextCursor ?? undefined;
    if (!page.pagination?.hasMore || !cursor) break;
  }
  return out;
}

/* ---------- saving the key and the private update link ---------- */

export type Connection = { id?: string; provider?: string; status?: string; externalAccountId?: string | null; createdAt?: string; host?: { displayName?: string | null; avatarUrl?: string | null } | null };

/** Checks a key works, saves it encrypted and asks Repull to tell us about changes. */
export async function saveRepullKey(accountId: string, key: string) {
  if (!/^[\x21-\x7e]{12,300}$/.test(key)) throw new HttpError(400, "That doesn't look like a Repull API key. Copy it again from your Repull dashboard.");
  ownerKey = null;
  await repull(key, "GET", "/v1/connect").catch((e: unknown) => {
    // A refused key gets its own message (the general one talks about the booking sites).
    if (e instanceof HttpError && (e.status === 400 || e.status === 403)) throw new HttpError(400, "Repull didn't accept that API key. Copy it again from your Repull dashboard (API keys) and paste the whole key.");
    throw e;
  });
  const s = await db();
  const a = await getAccount(accountId);
  await dropWebhook(a); // an old key's webhook
  const token = a?.repull_hook_token || randomBytes(24).toString("base64url");
  await s`update accounts set repull_api_key_enc = ${encrypt(key)}, repull_hook_token = ${token}, repull_webhook_id = null, repull_error = null where id = ${accountId}`;
  await ensureWebhook(accountId);
}

export async function removeRepull(accountId: string) {
  const a = await getAccount(accountId);
  await dropWebhook(a);
  const s = await db();
  await s`update accounts set repull_api_key_enc = null, repull_webhook_id = null, repull_error = null where id = ${accountId}`;
  ownerKey = null;
}

/** The host's private link Repull calls when something changes. */
export function hookUrl(token: string) {
  const base = mainOrigin();
  return base ? `${base}/api/repull/hook/${token}` : null;
}

/** Registers the private update link with Repull (only on a public https address; local test servers can't be reached). */
export async function ensureWebhook(accountId: string) {
  const a = await getAccount(accountId);
  if (a && !a.repull_api_key_enc && !a.is_owner && a.repull_workspace_id) {
    // Sub-workspace events arrive on the main workspace's webhook, tagged with their workspace: make sure that one exists.
    const s = await db();
    const [o] = await s<{ id: string }[]>`select id from accounts where is_owner order by created_at limit 1`;
    if (o && o.id !== accountId) await ensureWebhook(o.id);
    return;
  }
  const key = await repullCred(a);
  if (!a || !key || a.repull_webhook_id?.startsWith(HOOK_V)) return;
  const s = await db();
  if (a.repull_webhook_id) { await dropWebhook(a); await s`update accounts set repull_webhook_id = null where id = ${accountId}`; }
  let token = a.repull_hook_token;
  if (!token) { token = randomBytes(24).toString("base64url"); await s`update accounts set repull_hook_token = ${token} where id = ${accountId}`; }
  const url = hookUrl(token);
  if (!url || !url.startsWith("https://") || /localhost|127\.0\.0\.1/.test(url)) return;
  try {
    const w = await repull<{ id?: string | number }>(key, "POST", "/v1/webhooks", { body: { url, events: HOOK_EVENTS, description: "TrustiHost calendar and guests" } });
    if (w?.id !== undefined) await s`update accounts set repull_webhook_id = ${HOOK_V + String(w.id)} where id = ${accountId}`;
  } catch (e) { console.error("repull webhook setup failed", accountId, e); /* the 30-minute check still keeps things in step */ }
}

async function dropWebhook(a: Account | null) {
  const key = await repullCred(a);
  if (!a?.repull_webhook_id || !key) return;
  await repull(key, "DELETE", `/v1/webhooks/${encodeURIComponent(a.repull_webhook_id.replace(HOOK_V, ""))}`).catch(() => undefined);
}

/* ---------- connecting booking sites ---------- */

/**
 * Asks Repull to look for listings the host has just created on Airbnb (and their other connected sites) now, instead of
 * waiting for its daily refresh. Repull answers straight away and imports in the background (a minute or two).
 */
export async function importNewListings(accountId: string) {
  const key = await repullCred(await getAccount(accountId));
  if (!key) throw new HttpError(400, "Connect your booking sites first.");
  const r = await repull<{ data?: Connection[] }>(key, "GET", "/v1/connect");
  let queued = 0, running = 0;
  const problems: string[] = [];
  for (const c of r.data ?? []) {
    const handle = c.externalAccountId ? `${c.provider}:${c.externalAccountId}` : c.id ? `${c.provider}:${c.id}` : null;
    if (!handle || !c.provider) continue;
    try { await repull(key, "POST", `/v1/connections/${encodeURIComponent(handle)}/imports`, { body: { scope: "listings" } }); queued++; }
    catch (e) {
      const m = (e as Error).message;
      if (/already running|conflict/i.test(m) && !/reauth/i.test(m)) running++;
      else problems.push(/reauth/i.test(m) ? `${c.provider === "booking" ? "Booking.com" : c.provider === "vrbo" ? "Vrbo" : "Airbnb"} needs reconnecting (Integrations → Booking sites).` : m.slice(0, 160));
    }
  }
  return { queued, running, problems };
}

export async function repullConnections(accountId: string) {
  const key = await repullCred(await getAccount(accountId));
  if (!key) return [];
  const r = await repull<{ data?: Connection[] }>(key, "GET", "/v1/connect");
  return (r.data ?? []).map((c) => ({ id: String(c.id ?? ""), provider: c.provider ?? "", status: c.status ?? "", name: c.host?.displayName ?? null, avatar: c.host?.avatarUrl ?? null, since: c.createdAt ?? null }));
}

/** Sites that have their own direct sign-in (no "pick a site" page in between). */
const DIRECT = new Set(["airbnb", "booking"]);
type Session = { url?: string; workspaceId?: string | number | null };
const goodUrl = (r?: Session | null) => (r?.url && /^https:\/\//.test(r.url) ? r.url : null);

/**
 * The page where the host signs in to one booking site. The first time a host connects, their own sub-workspace is
 * opened (named after their business, tagged with their account id) and saved. Airbnb and Booking.com then go
 * straight to that site's sign-in.
 */
export async function connectSession(accountId: string, returnTo: string, provider: string) {
  if (!/^[a-z0-9._-]{2,40}$/.test(provider)) throw new HttpError(400, "Unknown booking site.");
  const a = await getAccount(accountId);
  if (!a) throw new HttpError(404, "Account not found.");
  // Each connected listing is billed to TrustiHost, so hosts pay first (hosts on their own Repull key pay Repull themselves).
  if (!paidForBookingSites(a) && !decrypt(a.repull_api_key_enc)?.trim())
    throw new HttpError(402, "Booking sites can be connected once your TrustiHost subscription is paid. Go to Billing to start it.");
  const state = accountId.slice(0, 8);
  // Airbnb with full access, so the calendar can be kept in step both ways (and the host isn't asked to choose).
  const direct = { redirectUrl: returnTo, state, ...(provider === "airbnb" ? { accessType: "full_access" } : {}) };
  let cred = await repullCred(a);
  let first: string | null = null;
  if (!cred) {
    const key = await platformKey();
    if (!key) throw new HttpError(503, "Booking-site connections aren't available yet. Please contact TrustiHost support.");
    const r = await repull<Session>(key, "POST", "/v1/connect", {
      body: { redirectUrl: returnTo, state, allowedProviders: [provider], workspace: { name: (a.name || "TrustiHost host").slice(0, 120), externalRef: accountId } },
    });
    const ws = r?.workspaceId != null ? String(r.workspaceId) : await findWorkspace(key, accountId);
    if (!ws) throw new HttpError(502, "Couldn't set up your booking-site connection. Please try again.");
    const s = await db();
    await s`update accounts set repull_workspace_id = ${ws}, repull_error = null where id = ${accountId}`;
    cred = { key, ws };
    first = goodUrl(r);
  }
  if (DIRECT.has(provider)) {
    try { const url = goodUrl(await repull<Session>(cred, "POST", `/v1/connect/${provider}`, { body: direct })); if (url) return url; }
    catch (e) { console.warn("direct connect page unavailable, using the one-site page", provider, (e as Error).message); }
  }
  if (first) return first;
  const url = goodUrl(await repull<Session>(cred, "POST", "/v1/connect", { body: { redirectUrl: returnTo, state, allowedProviders: [provider] } }));
  if (!url) throw new HttpError(502, "The booking site didn't open a sign-in page. Please try again.");
  return url;
}

/** A host's sub-workspace by our account id, if the connect call didn't say which one it opened. */
async function findWorkspace(key: string, accountId: string): Promise<string | null> {
  try {
    const all = await repull<{ data?: { workspaceId?: string | number; externalRef?: string | null; active?: boolean }[] }>(key, "GET", "/v1/workspaces", { query: { limit: 100 } });
    const w = (all.data ?? []).find((x) => x.externalRef === accountId && x.active !== false);
    return w?.workspaceId != null ? String(w.workspaceId) : null;
  } catch { return null; }
}

export async function disconnectProvider(accountId: string, provider: string) {
  if (!/^[a-z0-9._-]{2,40}$/.test(provider)) throw new HttpError(400, "Unknown booking site.");
  const key = await repullCred(await getAccount(accountId));
  if (!key) throw new HttpError(400, "No booking sites are connected.");
  await repull(key, "DELETE", `/v1/connect/${encodeURIComponent(provider)}`);
}

/* ---------- listings ---------- */

/** A row from `GET /v1/listings/{id}?include=amenities`. `isPresent: false` means the host has said the listing doesn't have it. */
type Amenity = { amenityKey?: string; name?: string; isPresent?: boolean | null };
type Photo = { url?: string; thumbnailUrl?: string | null; caption?: string | null; sortOrder?: number; [k: string]: unknown };
/** A photo's full-size address, whatever Repull calls the field (url, largeUrl, xlPictureUrl, original…). */
function photoUrl(x: Photo): string | null {
  if (typeof x.url === "string" && /^https:\/\//.test(x.url)) return x.url;
  const keys = Object.keys(x).filter((k) => /url/i.test(k) && typeof x[k] === "string" && /^https:\/\//.test(x[k] as string));
  const rank = (k: string) => (/xx?l|large|original|full|hd/i.test(k) ? 0 : /medium|picture/i.test(k) ? 1 : /thumb|small/i.test(k) ? 3 : 2);
  keys.sort((a, b) => rank(a) - rank(b));
  return keys.length ? (x[keys[0]] as string) : null;
}
type Listing = {
  id?: string | number; name?: string; publicName?: string | null; address?: { street?: string | null; line1?: string | null; city?: string | null; postalCode?: string | null; country?: string | null } | null;
  latitude?: number | null; longitude?: number | null; thumbnailUrl?: string | null; status?: string;
  channels?: { platform?: string; externalId?: string; active?: boolean }[];
  amenities?: Amenity[];
  content?: { title?: string | null; summary?: string | null; description?: string | null; space?: string | null; houseRules?: string | null; transit?: string | null; gettingAround?: string | null; amenities?: string[] } | null;
  details?: { propertyType?: string | null; roomTypeCategory?: string | null; bedrooms?: number | null; bathrooms?: string | number | null; beds?: number | null; personCapacity?: number | null;
    checkInTimeStart?: string | null; checkInTimeEnd?: string | null; checkOutTime?: string | null; minNights?: number | null; maxNights?: number | null;
    wifiNetwork?: string | null; wifiPassword?: string | null; directions?: string | null } | null;
  photos?: Photo[];
};
export type RepullMeta = { id: string; channels: string[]; lat?: number; lng?: number; images: { id: string; url: string; caption: string }[]; imported: string[]; synced_at: string; amenities_at?: string;
  detail_at?: string; tries?: Record<string, number> };

const txt = (v: unknown, max = 4000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const pos = (v: unknown) => { const n = typeof v === "string" ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null; };
const coord = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max && v !== 0 ? v : undefined);
/** "15:00", "3 PM" or 15 → "15:00". */
function hour(v: unknown) {
  if (typeof v === "number" && v >= 0 && v <= 23) return `${String(Math.floor(v)).padStart(2, "0")}:00`;
  if (typeof v !== "string") return null;
  const m = v.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let h = Number(m[1]); if (m[3]?.toLowerCase() === "pm" && h < 12) h += 12; if (m[3]?.toLowerCase() === "am" && h === 12) h = 0;
  return h <= 23 ? `${String(h).padStart(2, "0")}:00` : null;
}
const ROOM: Record<string, string> = { entire_home: "Entire home", private_room: "Private room", shared_room: "Shared room" };

function profilePatch(l: Listing) {
  const names = [...(l.content?.amenities ?? []), ...(l.amenities ?? []).filter((a) => a.isPresent !== false).map((a) => a.name || (a.amenityKey ?? "").replace(/_/g, " "))].filter(Boolean) as string[];
  const amen = new Set<string>(); const other: string[] = [];
  let pets: string | null = null;
  for (const n of names) {
    if (/pets? allowed/i.test(n)) { pets = "Allowed"; continue; }
    const hit = AMENITIES.filter(([re]) => re.test(n)).map(([, v]) => v);
    if (hit.length) hit.forEach((h) => amen.add(h)); else other.push(n);
  }
  const c = l.content ?? {}, d = l.details ?? {};
  const room = (d.roomTypeCategory ?? "").toLowerCase().replace(/\s+/g, "_");
  return {
    essentials: { listing_title: txt(c.title, 120) ?? txt(l.publicName, 120), summary: txt(c.description, 5000) ?? txt([c.summary, c.space].filter(Boolean).join("\n\n"), 5000),
      type: ROOM[room] ?? null, bedrooms: typeof d.bedrooms === "number" ? d.bedrooms : null, beds: pos(d.beds), bathrooms: pos(d.bathrooms), sleeps: pos(d.personCapacity) },
    arrival: { checkin_from: hour(d.checkInTimeStart), checkin_until: hour(d.checkInTimeEnd), checkout_by: hour(d.checkOutTime),
      arrival_steps: txt(d.directions), wifi_name: txt(d.wifiNetwork, 200), wifi_password: txt(d.wifiPassword, 200) },
    location: { postcode: txt(l.address?.postalCode, 12), country: txt(l.address?.country, 60), getting_there: txt(c.transit) ?? txt(c.gettingAround) },
    amenities: { list: [...amen], extra: other.length ? [...new Set(other)].join(", ").slice(0, 300) : null },
    rules: { pets, house_rules: txt(c.houseRules) },
    general: { min_stay: pos(d.minNights), max_stay: pos(d.maxNights) },
  };
}

const photoId = (url: string) => createHash("sha1").update(url.split("?")[0]).digest("hex").slice(0, 16);

/**
 * Expansions for `GET /v1/listings`. That list endpoint does not accept `amenities` (Repull returns 422):
 * amenities come from the single-listing endpoint, see listingAmenities().
 */
const LIST_INCLUDE = "content,details,photos";
const AMENITY_DAYS = 1; // amenities rarely change: read them once a day per listing, not on every 10-minute check

async function listListings(key: Cred) {
  try {
    return await all<Listing>(key, "/v1/listings", { include: LIST_INCLUDE }, 2000);
  } catch (e) {
    // If Repull ever stops accepting one of the expansions, still bring the listings in (without the extra detail) rather than failing.
    if (e instanceof HttpError && e.status === 422 && /include/i.test(e.message)) {
      console.warn("repull listings: expansions refused, importing without them:", e.message);
      return all<Listing>(key, "/v1/listings", {}, 2000);
    }
    throw e;
  }
}

/** One listing's amenities. Returns null if Repull can't give them (inactive listing, temporary error): the import carries on without them. */
async function listingAmenities(key: Cred, id: string): Promise<Amenity[] | null> {
  try {
    const l = await repull<Listing & { data?: Listing }>(key, "GET", `/v1/listings/${encodeURIComponent(id)}`, { query: { include: "amenities" } });
    const rows = l?.amenities ?? l?.data?.amenities;
    return Array.isArray(rows) ? rows : [];
  } catch (e) {
    console.warn(`repull amenities for listing ${id} skipped:`, (e as Error).message);
    return null;
  }
}

/** Brings Repull listings in as properties, linking ones that already exist with the same name (added by hand or imported before). */
export async function syncListings(accountId: string, key: Cred) {
  const listings = await listListings(key);
  const s = await db();
  let added = 0, linked = 0, fields = 0;
  const photos: { id: string; name: string; waiting: number }[] = [];
  for (const l of listings) {
    if (l.id === undefined || l.status === "archived") continue;
    const rid = String(l.id);
    const name = (txt(l.name, 120) || txt(l.publicName, 120) || txt(l.content?.title, 120) || `Listing ${rid}`)!;
    const city = txt(l.address?.city, 80) ?? "", address = txt(l.address?.line1 ?? l.address?.street, 200) ?? "";
    let [p] = await s<{ id: string }[]>`select id from properties where account_id = ${accountId} and repull_id = ${rid}`;
    if (!p) {
      [p] = await s<{ id: string }[]>`select id from properties where account_id = ${accountId} and repull_id is null and lower(trim(name)) = ${name.toLowerCase()} limit 1`;
      if (p) { await s`update properties set repull_id = ${rid} where id = ${p.id}`; linked++; }
    }
    if (!p) {
      let slug = slugify(name);
      if ((await s`select 1 from properties where slug = ${slug}`).length) slug = `${slug}-${rid}`.slice(0, 70);
      [p] = await s<{ id: string }[]>`insert into properties (account_id, name, slug, city, address, repull_id) values (${accountId}, ${name}, ${slug}, ${city}, ${address}, ${rid}) returning id`;
      added++;
    } else {
      await s`update properties set city = case when city = '' then ${city} else city end, address = case when address = '' then ${address} else address end where id = ${p.id}`;
    }
    const prev = ((await rawProfile(p.id)).repull ?? {}) as Partial<RepullMeta>;
    // A listing with no photos here whose earlier copies all failed: start its photos again.
    if (prev.imported?.length) {
      const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from property_photos where property_id = ${p.id}`.catch(() => [{ n: 1 }]);
      if (!n) { prev.imported = []; prev.tries = {}; prev.detail_at = undefined; }
    }
    let amenitiesAt = prev.amenities_at;
    if (!amenitiesAt || Date.now() - Date.parse(amenitiesAt) > AMENITY_DAYS * 864e5) {
      const rows = await listingAmenities(key, rid);
      if (rows) { l.amenities = rows; amenitiesAt = new Date().toISOString(); }
    }
    // The list can leave out a listing's description, details or photos. Then read the listing on its own (at most once
    // a day), and if there are still no photos, read them from Airbnb's photo tour.
    const thin = !l.content?.title && !l.content?.description || !l.details?.bedrooms && !l.details?.personCapacity || !(l.photos ?? []).some(photoUrl);
    let detailAt = prev.detail_at;
    if (thin && (!detailAt || Date.now() - Date.parse(detailAt) > 864e5)) {
      detailAt = new Date().toISOString();
      try {
        const one = await repull<Listing & { data?: Listing }>(key, "GET", `/v1/listings/${encodeURIComponent(rid)}`, { query: { include: "content,details,photos,amenities" } });
        const d = one?.data ?? one;
        if (d) {
          if (d.content) l.content = { ...(d.content ?? {}), ...Object.fromEntries(Object.entries(l.content ?? {}).filter(([, v]) => v)) };
          if (d.details) l.details = { ...(d.details ?? {}), ...Object.fromEntries(Object.entries(l.details ?? {}).filter(([, v]) => v != null)) };
          if (!(l.photos ?? []).some(photoUrl) && d.photos?.length) l.photos = d.photos;
          if (d.amenities?.length && !l.amenities?.length) l.amenities = d.amenities;
          l.address ??= d.address; l.latitude ??= d.latitude; l.longitude ??= d.longitude;
        }
      } catch (e) { console.warn(`repull listing ${rid} details skipped:`, (e as Error).message); }
      if (!(l.photos ?? []).some(photoUrl) && (l.channels ?? []).some((c) => /airbnb/i.test(c.platform ?? ""))) {
        try {
          const r = await repull<unknown>(key, "GET", `/v1/channels/airbnb/listings/${encodeURIComponent(rid)}/photos`);
          const rows = Array.isArray(r) ? r : ((r as { data?: unknown[]; items?: unknown[]; photos?: unknown[] })?.data ?? (r as { items?: unknown[] })?.items ?? (r as { photos?: unknown[] })?.photos ?? []);
          l.photos = (rows as Photo[]).map((x, i) => ({ ...x, sortOrder: typeof x.sortOrder === "number" ? x.sortOrder : i }));
        } catch (e) { console.warn(`repull airbnb photos for ${rid} skipped:`, (e as Error).message); }
      }
    }
    const images = (l.photos ?? []).map((x) => ({ x, url: photoUrl(x) })).filter((y): y is { x: Photo; url: string } => !!y.url)
      .sort((a, b) => (a.x.sortOrder ?? 0) - (b.x.sortOrder ?? 0)).map(({ x, url }) => ({ id: photoId(url), url, caption: (typeof x.caption === "string" ? x.caption : "").slice(0, 200) }));
    const meta: RepullMeta = {
      id: rid, channels: (l.channels ?? []).filter((c) => c.active !== false).map((c) => (c.platform ?? "").toLowerCase()).filter(Boolean),
      lat: coord(l.latitude, 90) ?? prev.lat, lng: coord(l.longitude, 180) ?? prev.lng,
      images: images.length ? images : prev.images ?? [], imported: prev.imported ?? [], synced_at: new Date().toISOString(), amenities_at: amenitiesAt,
      detail_at: detailAt, tries: prev.tries,
    };
    fields += await fillProfile(p.id, profilePatch(l), { repull: meta });
    const waiting = meta.images.filter((i) => !meta.imported.includes(i.id)).length;
    if (waiting) photos.push({ id: p.id, name, waiting });
  }
  if (added) await syncQuantity(accountId);
  return { listings: listings.length, added, linked, fields, photos };
}

/* ---------- photos ---------- */

const MAX_PHOTOS = 40;
const MAX_BYTES = 15 * 1024 * 1024;

/** Download one picture and make it a sensible size for the web. */
async function fetchPhoto(url: string): Promise<{ data: Buffer; type: string } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: "follow" });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES || !looksLikeImage(buf)) return null;
    try {
      const sharp = (await import("sharp")).default;
      const out = await sharp(buf).rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
      return { data: out, type: "image/jpeg" };
    } catch {
      return buf.length <= 4 * 1024 * 1024 ? { data: buf, type: type === "image/jpg" ? "image/jpeg" : type } : null;
    }
  } catch { return null; }
}

/**
 * Copies a listing's photos from Repull into TrustiHost, a batch at a time so each request stays short.
 * Photos already copied are never copied again, even if the host deleted them here.
 */
export async function importRepullPhotos(accountId: string, propertyId: string) {
  const s = await pdb();
  const [p] = await s<{ id: string }[]>`select id from properties where id = ${propertyId} and account_id = ${accountId}`;
  if (!p) throw new HttpError(404, "That listing doesn't exist.");
  const meta = (await rawProfile(propertyId)).repull as RepullMeta | undefined;
  if (!meta?.images) return { added: 0, left: 0, failed: 0 };
  meta.imported ??= [];
  // Photos copied earlier that turned out unreadable: remove them and copy them again.
  const bad = await s<{ key: string; source: string }[]>`select key, source from property_photos where property_id = ${propertyId} and broken and source like 'repull:%'`;
  if (bad.length) {
    await s`delete from property_photos where key = any(${bad.map((b) => b.key)})`;
    const again = new Set(bad.map((b) => b.source.slice(7)));
    meta.imported = meta.imported.filter((id) => !again.has(String(id)));
    if (meta.tries) for (const id of again) delete meta.tries[id];
  }
  const todo = meta.images.filter((i) => !meta.imported.includes(i.id));
  const [{ n, top }] = await s<{ n: number; top: number }[]>`select count(*)::int as n, coalesce(max(position), -1)::int as top from property_photos where property_id = ${propertyId}`;
  const room = Math.max(0, MAX_PHOTOS - n);
  const batch = todo.slice(0, Math.min(8, room));
  const got = await Promise.all(batch.map((i) => fetchPhoto(i.url)));
  let added = 0, failed = 0, at = top + 1;
  for (const [k, img] of batch.entries()) {
    const g = got[k];
    if (g) {
      await s`insert into property_photos (key, property_id, position, data, type, caption, source)
        values (${randomBytes(12).toString("hex")}, ${propertyId}, ${at++}, ${g.data}, ${g.type}, ${img.caption}, ${"repull:" + img.id})`;
      added++;
      meta.imported.push(img.id);
    } else {
      // A download that fails is tried again on later syncs, up to 3 times, before it's skipped.
      failed++;
      meta.tries ??= {};
      meta.tries[img.id] = (meta.tries[img.id] ?? 0) + 1;
      if (meta.tries[img.id] >= 3) meta.imported.push(img.id);
    }
  }
  if (!room) for (const i of todo) meta.imported.push(i.id); // no room left: skip the rest rather than waiting for ever
  await fillProfile(propertyId, {}, { repull: meta });
  const left = room ? meta.images.filter((i) => !meta.imported.includes(i.id)).length : 0;
  return { added, left, failed };
}

/** Copies every waiting photo for the host (used after automatic syncs, a few listings at a time). */
async function importWaitingPhotos(accountId: string, list: { id: string }[], budgetMs = 60_000) {
  const start = Date.now();
  for (const p of list) {
    for (let round = 0; round < 6 && Date.now() - start < budgetMs; round++) {
      const r = await importRepullPhotos(accountId, p.id).catch(() => ({ left: 0 }));
      if (!r.left) break;
    }
    if (Date.now() - start >= budgetMs) break;
  }
}

/* ---------- reservations ---------- */

type Reservation = {
  id: string | number; listingId: string | number; checkIn: string; checkOut: string; status: string; source?: string | null; platform?: string | null; confirmationCode?: string;
  guestName?: string | null; primaryGuest?: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null; phoneNumber?: string | null; phones?: (string | null)[] | null } | null;
  occupancy?: { total?: number | null; adults?: number | null; children?: number | null } | null;
  financials?: { totalPrice?: number | null; currency?: string | null } | null; totalPrice?: string; currency?: string;
};

const CHANNELS: [RegExp, string][] = [[/airbnb/i, "airbnb"], [/booking/i, "booking"], [/vrbo|homeaway/i, "vrbo"], [/expedia/i, "expedia"], [/google/i, "google"], [/plum/i, "plumguide"], [/direct|website|owner/i, "direct"]];
export const repullChannel = (v?: string | null) => CHANNELS.find(([re]) => re.test(v || ""))?.[1] ?? "other";
const SITE_NAMES: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia", plumguide: "Plum Guide", direct: "direct", google: "Google" };
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

async function syncReservations(accountId: string, key: Cred, announce: boolean) {
  const props = await accountProperties(accountId);
  const byRepull = new Map(props.filter((p) => p.repull_id).map((p) => [String(p.repull_id), p.id]));
  const names = new Map(props.map((p) => [p.id, p.name]));
  if (!byRepull.size) return { imported: 0, removed: 0, skipped: 0 };
  const t = await channelDb(accountId);
  const today = new Date().toISOString().slice(0, 10);
  // Past stays: the full history (as far back as the booking sites give, up to 3 years) on the first sync and once a week
  // after that; in between, only stays that ended in the last 60 days, to keep each sync quick.
  await t`create table if not exists repull_meta (k text primary key, v text not null, updated_at timestamptz not null default now())`;
  const [hist] = await t<{ fresh: boolean }[]>`select updated_at > now() - interval '7 days' as fresh from repull_meta where k = 'history_at'`;
  const full = !hist?.fresh;
  const rows = await all<Reservation>(key, "/v1/reservations", { check_out_after: addDays(today, full ? -1100 : -60) }, full ? 50000 : 10000);
  if (full) await t`insert into repull_meta (k, v) values ('history_at', ${today}) on conflict (k) do update set v = excluded.v, updated_at = now()`;
  const notes: { kind: "new" | "cancelled"; r: Reservation; propertyId: string; name: string | null }[] = [];
  let imported = 0, removed = 0, skipped = 0;
  for (const r of rows) {
    const propertyId = byRepull.get(String(r.listingId));
    const ci = r.checkIn?.slice(0, 10), co = r.checkOut?.slice(0, 10);
    if (!propertyId || !ci || !co || co <= ci) { skipped++; continue; }
    const ext = String(r.id);
    const g = r.primaryGuest ?? {};
    const name = (txt(r.guestName, 120) ?? txt([g.firstName, g.lastName].filter(Boolean).join(" "), 120));
    if (r.status === "cancelled" || r.status === "pending") {
      const gone = (await t`delete from bookings where property_id = ${propertyId} and source = 'repull' and external_id = ${ext} and kind = 'booking'`).count;
      removed += gone;
      if (gone && r.status === "cancelled" && co >= today) notes.push({ kind: "cancelled", r, propertyId, name });
      continue;
    }
    const owner = /owner/i.test(r.source || r.platform || "");
    const guests = r.occupancy?.total ?? ((r.occupancy?.adults ?? 0) + (r.occupancy?.children ?? 0) || null);
    const total = r.financials?.totalPrice ?? (r.totalPrice ? Number(r.totalPrice) : null);
    const currency = (r.financials?.currency ?? r.currency ?? null)?.toUpperCase().slice(0, 3) ?? null;
    const [row] = await t<{ inserted: boolean }[]>`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, guest_name, guests, total, currency, guest_email, guest_phone)
      values (${propertyId}, ${repullChannel(r.source || r.platform)}, 'repull', ${ext}, ${ci}, ${co}, ${owner ? "blocked" : "booking"}, ${name}, ${guests}, ${Number.isFinite(total) ? total : null}, ${currency},
        ${txt(g.email, 160)}, ${txt(g.phone ?? g.phoneNumber ?? g.phones?.find(Boolean) ?? null, 40)})
      on conflict (property_id, source, external_id) do update set channel = excluded.channel, check_in = excluded.check_in, check_out = excluded.check_out, kind = excluded.kind,
        guest_name = coalesce(excluded.guest_name, bookings.guest_name), guests = excluded.guests, total = excluded.total, currency = excluded.currency,
        guest_email = coalesce(excluded.guest_email, bookings.guest_email), guest_phone = coalesce(excluded.guest_phone, bookings.guest_phone), updated_at = now()
      returning (xmax = 0) as inserted`;
    if (row?.inserted && !owner && co >= today) notes.push({ kind: "new", r, propertyId, name });
    imported++;
  }
  // Repull is now the source for these homes: bookings imported earlier from Hostaway are replaced by Repull's.
  await t`delete from bookings where source = 'hostaway' and property_id = any(${[...byRepull.values()]})`;
  if (announce && notes.length) {
    const to = await hostsOf(accountId);
    for (const n of notes.slice(0, 25)) {
      const site = SITE_NAMES[repullChannel(n.r.source || n.r.platform)] ?? "a booking site";
      const when = `${nice(n.r.checkIn.slice(0, 10))} – ${nice(n.r.checkOut.slice(0, 10))}`;
      await send(accountId, to, n.kind === "new"
        ? { kind: "channel_booking", url: "/channels", dedupe: `repull:new:${n.r.id}`, title: `New ${site} booking: ${names.get(n.propertyId) ?? "listing"}`, body: `${n.name || "A guest"}, ${when}.` }
        : { kind: "channel_booking", url: "/channels", dedupe: `repull:cancel:${n.r.id}`, title: `Cancelled on ${site}: ${names.get(n.propertyId) ?? "listing"}`, body: `${n.name || "A guest"}, ${when}. The dates are free again.` },
      ).catch(() => undefined);
    }
  }
  return { imported, removed, skipped };
}

/* ---------- calendar: tell the booking sites about stays booked elsewhere ---------- */

const BLOCKS_SCHEMA = `
create table if not exists repull_blocks (
  property_id uuid not null,
  night date not null,
  primary key (property_id, night)
);
create table if not exists repull_opened (
  property_id uuid not null,
  night date not null,
  at timestamptz not null default now(),
  primary key (property_id, night)
);`;
const blocksReady = new WeakMap<object, Promise<void>>();

/**
 * Nights taken by stays that didn't come through Repull (direct and website bookings, blocks added in TrustiHost,
 * other sites' calendar links) are closed on the listing through Repull, which passes them to Airbnb, Booking.com
 * and Vrbo. Nights we closed that are free again are reopened. Only nights TrustiHost closed are ever reopened.
 */
/** After a booking is added, changed or removed here: close or reopen those nights on the linked booking sites straight away. */
export function pushCalendarSoon(accountId: string) {
  after(() => pushCalendar(accountId).then(() => undefined).catch((e) => console.error("repull calendar push failed", accountId, e)));
}

/** Repull's calendar body: the nights (YYYY-MM-DD) and open/closed. Price and minimum stay are
 *  never sent, so the host's own prices and minimum stays on the booking site are left exactly as they are. */
const nights = (dates: string[], available: boolean) => ({ dates, available });
/** Repull's Airbnb-only calendar body (per-date open/closed). The path takes the Repull listing id. */
const airbnbNights = (dates: string[], available: boolean) => ({ type: "calendar", operations: [{ dates, availability: available ? "available" : "unavailable" }] });
type Synced = { data?: { synced?: { attempted?: number; succeeded?: number; failed?: number; authErrors?: number } } };
/** Repull says whether the calendar write reached the booking sites: turn a failure into a clear message. */
/** Also writes Airbnb's own calendar (a block made in TrustiHost must show as closed on Airbnb, an open as open).
 *  "skip" = the listing isn't on Airbnb. Returns an error message when Airbnb refused. */
async function airbnbWrite(key: Cred, rid: string, dates: string[], available: boolean): Promise<"ok" | "skip" | string> {
  try {
    for (let i = 0; i < dates.length; i += 365) {
      const r = await repull<Record<string, unknown> & { data?: Record<string, unknown> }>(key, "PUT", `/v1/channels/airbnb/listings/${encodeURIComponent(rid)}/availability`, { body: airbnbNights(dates.slice(i, i + 365), available) });
      // Repull can answer OK while Airbnb quietly refuses: a failed job status carries Airbnb's reason.
      const x = (r?.data ?? r ?? {}) as Record<string, unknown>;
      const status = String(x.status ?? x.jobStatus ?? "");
      if (/fail|error|reject/i.test(status)) return `Airbnb refused it: ${String(x.message ?? x.error ?? status).slice(0, 200)}`;
    }
    return "ok";
  } catch (e) {
    const msg = (e as Error).message;
    if (/not_api_connected|not api connected/i.test(msg)) return "Airbnb isn't accepting changes for this listing yet. Contact TrustiHost support and we'll sort it.";
    if (/not.?found|404|no airbnb|not on airbnb/i.test(msg)) return "skip";
    return msg.slice(0, 200);
  }
}
/** Reads Airbnb's calendar back for these nights: the ones that aren't yet the way TrustiHost set them. null = couldn't read. */
export async function airbnbMismatch(accountId: string, propertyId: string, dates: string[], closed: boolean): Promise<string[] | null> {
  if (!dates.length) return [];
  const key = await repullCred(await getAccount(accountId));
  const p = (await accountProperties(accountId)).find((x) => x.id === propertyId);
  if (!key || !p?.repull_id) return null;
  const sorted = [...dates].sort();
  airIds.delete(p.repull_id);
  const cal = await airbnbCalendar(key, p.repull_id, sorted[0], sorted[sorted.length - 1]).catch(() => null);
  if (!cal?.size) return null;
  return sorted.filter((d) => cal.has(d) && cal.get(d) !== closed);
}
function checkSynced(r: unknown) {
  const sy = (r as Synced | null)?.data?.synced;
  if (!sy) return;
  if (sy.authErrors) throw new HttpError(502, "Repull couldn't reach the booking site: the connection needs signing in again (Integrations → Booking sites → reconnect).");
  if (sy.attempted && !sy.succeeded) throw new HttpError(502, "Repull saved the change but the booking site didn't accept it. Try again in a minute.");
}

export type PushResult = { closed: number; opened: number; failed: number; error?: string; airbnbError?: string; off?: "not_allowed" | "not_connected" };

/** `only`: just these listings (a block added on the Best Bookings page), so the change reaches the booking sites in seconds. */
export async function pushCalendar(accountId: string, key?: Cred, only?: string[]): Promise<PushResult> {
  const acct = await getAccount(accountId);
  key ??= await repullCred(acct);
  const pushing = acct?.repull_push_calendar !== false && !!key;
  // Best Bookings: duplicate listings of one home. Dates taken on one listing (a stay it keeps, or a block) are closed
  // on the others; dates only held by stays it passes on stay open. A kept stay that's cancelled is replaced or reopened.
  let closures = new Map<string, Set<string>>(), planOk = false;
  try {
    const { plans: list } = await bestPlans(accountId);
    await watchCancellations(accountId, list, pushing).catch((e) => console.error("best bookings cancellation check failed", e));
    // Automatic blocking is off for now (owner's choice): Best Bookings no longer closes duplicate listings on the
    // booking sites. Nights it closed before are reopened below (they're no longer wanted). Hosts block by hand.
    closures = AUTO_BLOCK ? homeClosures(list) : new Map(); planOk = true;
  } catch (e) { console.error("best bookings calendar plan failed", accountId, e); }
  // The host chose "Don't change anything on the booking sites": TrustiHost only reads.
  if (!key) return { closed: 0, opened: 0, failed: 0, off: "not_connected" };
  if (!pushing) return { closed: 0, opened: 0, failed: 0, off: "not_allowed" };
  const props = (await accountProperties(accountId)).filter((p) => p.repull_id && (!only || only.includes(p.id)));
  if (!props.length) return { closed: 0, opened: 0, failed: 0, off: "not_connected" };
  const t = await channelDb(accountId);
  if (!blocksReady.has(t)) blocksReady.set(t, t.unsafe(BLOCKS_SCHEMA).then(() => undefined).catch((e) => { blocksReady.delete(t); throw e; }));
  await blocksReady.get(t);
  const today = new Date().toISOString().slice(0, 10), last = addDays(today, 729);
  const ids = props.map((p) => p.id);
  const stays = await t<{ property_id: string; channel: string; source: string; check_in: string; check_out: string }[]>`
    select property_id, channel, source, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out from bookings
    where property_id = any(${ids}) and source not in ('repull', 'hostaway') and kind in ('booking', 'blocked') and check_out > ${today}`;
  const have = await t<{ property_id: string; night: string }[]>`select property_id, to_char(night, 'YYYY-MM-DD') as night from repull_blocks where property_id = any(${ids}) and night >= ${today}`;
  await t`delete from repull_blocks where night < ${today}`;
  let closed = 0, opened = 0, failed = 0, error: string | undefined, airbnbError: string | undefined;
  for (const p of props) {
    const linked = (((await rawProfile(p.id)).repull ?? {}) as Partial<RepullMeta>).channels ?? [];
    const want = new Set<string>();
    for (const b of stays) {
      if (b.property_id !== p.id) continue;
      // A calendar link from a site Repull already manages for this home: that site has the stay itself.
      if (b.source === "ical" && linked.some((c) => repullChannel(c) === b.channel)) continue;
      for (let d = b.check_in < today ? today : b.check_in; d < b.check_out && d <= last; d = addDays(d, 1)) want.add(d);
    }
    for (const d of closures.get(p.id) ?? []) if (d >= today && d <= last) want.add(d);
    const had = new Set(have.filter((h) => h.property_id === p.id).map((h) => h.night));
    // If the Best Bookings plan couldn't be worked out, nothing is reopened (it might be a duplicate's booked night).
    const close = [...want].filter((d) => !had.has(d)).sort(), open = planOk ? [...had].filter((d) => !want.has(d)).sort() : [];
    try {
      for (let i = 0; i < close.length; i += 365) {
        const dates = close.slice(i, i + 365);
        checkSynced(await repull<unknown>(key, "PUT", `/v1/availability/${encodeURIComponent(p.repull_id!)}`, { body: nights(dates, false) }));
        const air = await airbnbWrite(key, p.repull_id!, dates, false);
        if (air !== "ok" && air !== "skip") { airbnbError ??= air; console.error("airbnb close failed", p.id, air); }
        await t`insert into repull_blocks ${t(dates.map((night) => ({ property_id: p.id, night })))} on conflict do nothing`;
        closed += dates.length;
      }
      for (let i = 0; i < open.length; i += 365) {
        const dates = open.slice(i, i + 365);
        checkSynced(await repull<unknown>(key, "PUT", `/v1/availability/${encodeURIComponent(p.repull_id!)}`, { body: nights(dates, true) }));
        const air = await airbnbWrite(key, p.repull_id!, dates, true);
        if (air !== "ok" && air !== "skip") { airbnbError ??= air; console.error("airbnb open failed", p.id, air); }
        await t`delete from repull_blocks where property_id = ${p.id} and night = any(${dates})`;
        opened += dates.length;
      }
    } catch (e) { failed++; error ??= (e as Error).message; console.error("repull calendar push failed", p.id, e); }
  }
  // Once: nights closed earlier (before TrustiHost also wrote Airbnb's own calendar) are sent to Airbnb too.
  if (!only) {
    try {
      await t`create table if not exists repull_meta (k text primary key, v text not null, updated_at timestamptz not null default now())`;
      const [done] = await t<{ k: string }[]>`select k from repull_meta where k = 'airbnb_resend_v1'`;
      if (!done) {
        for (const p of props) {
          const nightsHeld = (await t<{ night: string }[]>`select to_char(night, 'YYYY-MM-DD') as night from repull_blocks where property_id = ${p.id} and night >= ${today} order by night`).map((r) => r.night);
          if (nightsHeld.length) { const air = await airbnbWrite(key, p.repull_id!, nightsHeld, false); if (air !== "ok" && air !== "skip") airbnbError ??= air; }
        }
        await t`insert into repull_meta (k, v) values ('airbnb_resend_v1', ${today}) on conflict (k) do nothing`;
      }
    } catch (e) { console.error("airbnb resend failed", accountId, e); }
  }
  return { closed, opened, failed, error, airbnbError };
}

/* ---------- calendar: check the closed nights really reached Repull and Airbnb ---------- */

export type CalendarCheck = { paused?: boolean; id: string; name: string; nights: number;
  repullOpen: string[]; airbnbOpen: string[] | null; airbnbNote: string | null; resent: number; error: string | null };

const isClosed = (v: unknown): boolean | null => {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  for (const k of ["available", "isAvailable", "is_available", "bookable"]) {
    if (typeof o[k] === "boolean") return !o[k];
    if (typeof o[k] === "number" && (o[k] === 0 || o[k] === 1)) return o[k] === 0;
  }
  for (const k of ["blocked", "isBlocked", "is_blocked", "closed"]) if (typeof o[k] === "boolean") return o[k] as boolean;
  for (const k of ["availableUnits", "available_units"]) if (typeof o[k] === "number") return o[k] === 0;
  for (const k of ["availability", "status"]) if (typeof o[k] === "string") {
    const s = (o[k] as string).toLowerCase();
    if (/unavail|block|closed|booked|reserved/.test(s)) return true;
    if (/avail|open/.test(s)) return false;
  }
  return null;
};
/** Reads a calendar reply in whichever shape it comes: rows with a date, or a map of date → fields. */
function calendarDays(r: unknown): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const visit = (x: unknown, depth: number) => {
    if (!x || depth > 3) return;
    if (Array.isArray(x)) {
      for (const row of x) {
        const d = row && typeof row === "object" ? String((row as Record<string, unknown>).date ?? (row as Record<string, unknown>).day ?? "").slice(0, 10) : "";
        const c = isClosed(row);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && c !== null) out.set(d, c);
      }
      return;
    }
    if (typeof x === "object") {
      for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k)) { const c = isClosed(v); if (c !== null) out.set(k, c); }
        else if (typeof v === "object") visit(v, depth + 1);
      }
    }
  };
  visit(r, 0);
  return out;
}

/**
 * For each listing: every night TrustiHost has closed, checked against Repull's calendar and Airbnb's own calendar.
 * Nights still open are sent again (Repull first; if Repull shows them closed but Airbnb doesn't, straight to Airbnb's
 * calendar through Repull), then read back. Only open/closed is ever sent.
 */
export async function checkCalendar(accountId: string, only?: string[], opts: { resend?: boolean; nights?: Map<string, string[]> } = {}): Promise<CalendarCheck[]> {
  const acct = await getAccount(accountId);
  const key = await repullCred(acct);
  if (!key) throw new HttpError(400, "Connect your booking sites first (Integrations → Booking sites).");
  if (acct?.repull_push_calendar === false) throw new HttpError(400, "You've chosen not to let TrustiHost change your calendars (Integrations → Booking sites).");
  await pushCalendar(accountId, key, only).catch((e) => console.error("calendar check: push first failed", e));
  const props = (await accountProperties(accountId)).filter((p) => p.repull_id && (!only || only.includes(p.id)));
  const t = await channelDb(accountId);
  if (!blocksReady.has(t)) blocksReady.set(t, t.unsafe(BLOCKS_SCHEMA).then(() => undefined).catch((e) => { blocksReady.delete(t); throw e; }));
  await blocksReady.get(t);
  const today = new Date().toISOString().slice(0, 10), horizon = addDays(today, 365);
  const out: CalendarCheck[] = [];
  for (const p of props) {
    const rid = p.repull_id!;
    const want = opts.nights?.get(p.id)?.filter((d) => d >= today).sort()
      ?? (await t<{ night: string }[]>`select to_char(night, 'YYYY-MM-DD') as night from repull_blocks where property_id = ${p.id} and night >= ${today} and night <= ${horizon} order by night`).map((r) => r.night);
    const row: CalendarCheck = { id: p.id, name: p.name, nights: want.length, repullOpen: [], airbnbOpen: null, airbnbNote: null, resent: 0, error: null };
    out.push(row);
    if (!want.length) continue;
    const from = want[0], to = want[want.length - 1];
    try {
      const readRepull = async () => calendarDays(await repull<unknown>(key, "GET", `/v1/availability/${encodeURIComponent(rid)}`, { query: { startDate: from, endDate: to } }));
      let days = await readRepull();
      row.repullOpen = want.filter((d) => days.get(d) === false);
      if (opts.resend && row.repullOpen.length) {
        for (let i = 0; i < row.repullOpen.length; i += 365) await repull(key, "PUT", `/v1/availability/${encodeURIComponent(rid)}`, { body: nights(row.repullOpen.slice(i, i + 365), false) });
        row.resent += row.repullOpen.length;
        days = await readRepull();
        row.repullOpen = want.filter((d) => days.get(d) === false);
      }
      if (!days.size) row.error = "Repull didn't send its calendar back.";
    } catch (e) {
      const m = (e as Error).message.replace(/^Repull:\s*/i, "");
      // A listing switched off in TrustiHost (not on the host's plan) can't be read: that's expected, not a fault.
      if (/inactive/i.test(m)) { row.paused = true; row.error = null; continue; }
      row.error = m;
    }
    // Airbnb's own calendar (as Repull last read it from Airbnb).
    try {
      // Same reader as "Compare with Airbnb" (it finds which id Airbnb's calendar answers to).
      const first = await airbnbCalendar(key, rid, from, to);
      if (!first || !first.size) { row.airbnbNote = first ? "Airbnb's calendar is empty for these dates" : "Not on Airbnb"; continue; }
      const readAir = async () => (await airbnbCalendar(key, rid, from, to)) ?? new Map<string, boolean>();
      let air2 = first;
      const known = want.filter((d) => air2.has(d));
      if (!known.length) { row.airbnbNote = "Airbnb's calendar doesn't cover these dates yet"; continue; }
      row.airbnbOpen = known.filter((d) => air2.get(d) === false);
      if (opts.resend && row.airbnbOpen.length && !row.repullOpen.length) {
        try {
          await repull(key, "PUT", `/v1/channels/airbnb/listings/${encodeURIComponent(rid)}/availability`, { body: airbnbNights(row.airbnbOpen ?? [], false) });
          row.resent += row.airbnbOpen.length;
          air2 = await readAir();
          row.airbnbOpen = known.filter((d) => air2.get(d) === false);
        } catch (e) { row.airbnbNote = `Airbnb didn't accept it: ${(e as Error).message.slice(0, 160)}`; }
      }
    } catch (e) { row.airbnbNote = `Couldn't check Airbnb: ${(e as Error).message.slice(0, 160)}`; }
  }
  return out;
}

/* ---------- calendar: bring in nights closed on the booking sites ---------- */

/** Which id Repull's Airbnb calendar answers to, per Repull listing ("" = not on Airbnb). Kept for 12 hours. */
const airIds = new Map<string, { id: string; at: number }>();
/** Airbnb's own calendar for a listing, as Repull last read it from Airbnb. null = not on Airbnb or unreadable. */
export async function airbnbCalendar(key: Cred, rid: string, from: string, to: string): Promise<Map<string, boolean> | null> {
  const read = async (id: string) => calendarDays(await repull<unknown>(key, "GET", `/v1/channels/airbnb/listings/${encodeURIComponent(id)}/availability`, { query: { startDate: from, endDate: to, start_date: from, end_date: to } }));
  const hit = airIds.get(rid);
  if (hit && Date.now() - hit.at < 12 * 3600_000) {
    if (!hit.id) return null;
    try { return await read(hit.id); } catch { airIds.delete(rid); }
  }
  let ext: string | undefined, onAirbnb: boolean | null = null;
  try {
    const l = await repull<Listing & { data?: Listing }>(key, "GET", `/v1/listings/${encodeURIComponent(rid)}`);
    const air = ((l?.data ?? l)?.channels ?? []).find((c) => /airbnb/i.test(c.platform ?? ""));
    onAirbnb = !!air;
    ext = air?.externalId ? String(air.externalId) : undefined;
  } catch { /* the listing lookup can fail for property ids: still try the id we have */ }
  for (const id of [...new Set([ext, rid].filter(Boolean) as string[])]) {
    try {
      const m = await read(id);
      if (m.size) { airIds.set(rid, { id, at: Date.now() }); return m; }
    } catch { /* try the next id */ }
  }
  if (onAirbnb === false) airIds.set(rid, { id: "", at: Date.now() });
  return null;
}

/** One listing's next 12 months of nights as Repull, Airbnb and TrustiHost each see them, for "Compare with Airbnb". */
export async function compareCalendar(accountId: string, propertyId: string) {
  const acct = await getAccount(accountId);
  const key = await repullCred(acct);
  if (!key) throw new HttpError(400, "Connect your booking sites first (Integrations → Booking sites).");
  const p = (await accountProperties(accountId)).find((x) => x.id === propertyId);
  if (!p) throw new HttpError(404, "Listing not found.");
  if (!p.repull_id) throw new HttpError(400, "This listing isn't connected through your booking sites.");
  const today = new Date().toISOString().slice(0, 10), to = addDays(today, 364);
  let rep: Map<string, boolean> | null = null, repErr: string | null = null, air: Map<string, boolean> | null = null, airErr: string | null = null, airRaw: string | null = null;
  try { rep = calendarDays(await repull<unknown>(key, "GET", `/v1/availability/${encodeURIComponent(p.repull_id)}`, { query: { startDate: today, endDate: to } })); }
  catch (e) { repErr = (e as Error).message.slice(0, 200); }
  airIds.delete(p.repull_id);
  try {
    air = await airbnbCalendar(key, p.repull_id, today, to);
    const id = airIds.get(p.repull_id)?.id;
    if (id) {
      const raw = await repull<unknown>(key, "GET", `/v1/channels/airbnb/listings/${encodeURIComponent(id)}/availability`, { query: { startDate: today, endDate: to } });
      airRaw = JSON.stringify(raw).slice(0, 400);
    }
  } catch (e) { airErr = (e as Error).message.slice(0, 200); }
  const t = await channelDb(accountId);
  const rows = await t<{ ci: string; co: string; kind: string; site: boolean }[]>`select to_char(check_in, 'YYYY-MM-DD') as ci, to_char(check_out, 'YYYY-MM-DD') as co, kind, (source = 'repull' and external_id like 'cal:%' and note = 'Closed on the booking site') as site from bookings where property_id = ${p.id} and check_out > ${today} and check_in <= ${to} and kind <> 'echo'`;
  const ours = new Map<string, string>();
  for (const r of rows) for (let d = r.ci < today ? today : r.ci; d < r.co && d <= to; d = addDays(d, 1)) if (ours.get(d) !== "booking" && !(r.site && ours.get(d) === "blocked")) ours.set(d, r.kind === "booking" ? "booking" : r.site ? "site" : "blocked");
  // Airbnb (and Repull) close every night past the host's booking window ("guests can book up to 6 months ahead"):
  // that closed run at the end isn't a block and can't be opened from here, so it's reported apart.
  const windowStart = (m: Map<string, boolean> | null) => {
    if (!m?.size) return null;
    const dates = [...m.keys()].sort(), lastDate = dates[dates.length - 1];
    if (m.get(lastDate) !== true) return null;
    let tail = lastDate;
    while (m.get(addDays(tail, -1)) === true) tail = addDays(tail, -1);
    const len = Math.round((Date.parse(lastDate) - Date.parse(tail)) / 86400_000) + 1;
    return len > 60 && windowEdge(today, tail) ? tail : null;
  };
  const windowFrom = [windowStart(air), windowStart(rep)].filter((x): x is string => !!x).sort()[0] ?? null;
  const days: { date: string; repull: boolean | null; airbnb: boolean | null; trustihost: string | null }[] = [];
  for (let d = today; d <= to; d = addDays(d, 1)) days.push({ date: d, repull: rep?.get(d) ?? null, airbnb: air?.get(d) ?? null, trustihost: ours.get(d) ?? null });
  // Why closed nights might be missing: TrustiHost thinks it closed them itself, or they were reopened in the last 20 minutes.
  const held = new Set<string>(), opened = new Set<string>();
  try {
    for (const r of await t<{ night: string }[]>`select to_char(night, 'YYYY-MM-DD') as night from repull_blocks where property_id = ${p.id} and night >= ${today} and night <= ${to}`) held.add(r.night);
    for (const r of await t<{ night: string }[]>`select to_char(night, 'YYYY-MM-DD') as night from repull_opened where property_id = ${p.id} and at > now() - interval '20 minutes'`) opened.add(r.night);
  } catch { /* tables not made yet */ }
  // Which Airbnb listing this is linked to (title and id), so the host can check it's the one they're looking at.
  let airbnbTitle: string | null = null, airbnbListing: string | null = null, syncCategory: string | null = null, writable: boolean | null = null, airbnbStatus: string | null = null;
  try {
    const id = airIds.get(p.repull_id)?.id;
    if (id) {
      const raw = await repull<Record<string, unknown> & { data?: Record<string, unknown> }>(key, "GET", `/v1/channels/airbnb/listings/${encodeURIComponent(id)}`);
      const x = (raw?.data ?? raw ?? {}) as Record<string, unknown>;
      const ext = [x.airbnbListingId, x.externalId, x.airbnbId, x.listingId].find((v) => v != null);
      airbnbListing = ext != null ? String(ext) : id;
      airbnbTitle = [x.name, x.title, x.nickname, x.publicName].find((v) => typeof v === "string" && v) as string | undefined ?? null;
      const pick = (o: Record<string, unknown>, k: string): unknown => o[k] ?? (o.sync as Record<string, unknown> | undefined)?.[k] ?? (o.settings as Record<string, unknown> | undefined)?.[k];
      const sc = pick(x, "syncCategory") ?? pick(x, "sync_category"); syncCategory = sc != null ? String(sc) : null;
      const w = pick(x, "writable"); writable = typeof w === "boolean" ? w : null;
      const st = pick(x, "status") ?? pick(x, "connectionStatus"); airbnbStatus = st != null && typeof st !== "object" ? String(st) : null;
    }
  } catch { /* optional */ }
  return { windowFrom, airbnbTitle, airbnbListing, syncCategory, writable, airbnbStatus, held: [...held].sort(), opened: [...opened].sort(), name: p.name, repullId: p.repull_id, airbnbId: airIds.get(p.repull_id)?.id || null, repErr, airErr, airRaw, repullDays: rep?.size ?? 0, airbnbDays: air?.size ?? 0, days };
}

type Day = { date?: string; available?: boolean; availableUnits?: number | null };
/**
 * Airbnb's booking window ("guests can book up to 3, 6, 9 or 12 months ahead") closes every night after a date that is
 * a whole number of months from today. A long closed run that starts anywhere else is the host's own block (e.g.
 * "closed from March onwards"), so it's brought in.
 */
function windowEdge(today: string, start: string) {
  const t = new Date(today + "T12:00:00Z"), s0 = Date.parse(start + "T12:00:00Z");
  for (let m = 1; m <= 24; m++) {
    const e = new Date(t); e.setUTCMonth(e.getUTCMonth() + m);
    if (Math.abs(s0 - e.getTime()) <= 3 * 86400_000) return true;
  }
  return false;
}
export type BlockedWhere = { propertyId: string; name: string; nights: number; first: string };
const CAL = "cal:";
/** Copy nights closed on Airbnb / Booking.com / Vrbo into TrustiHost as blocks, so the Calendar matches the booking sites.
 * They're removed again when the night opens on the site. (Past the booking window is left out.) */
export const IMPORT_SITE_BLOCKS = true;
/** Close a duplicate listing's nights on the booking sites when its twin is booked (Best Bookings). Off: manual for now. */
const AUTO_BLOCK = false;

/**
 * Nights closed on the listing itself (blocked by hand on Airbnb, Booking.com or Vrbo, or held by a booking site)
 * that no reservation explains are added to the TrustiHost calendar as blocked dates, so it matches the booking sites.
 * Nights TrustiHost closed itself are left out, so nothing loops. Runs for the next 12 months.
 */
export async function pullCalendar(accountId: string, key: Cred, onlyProperty?: string) {
  const props = (await accountProperties(accountId)).filter((p) => p.repull_id && (!onlyProperty || p.id === onlyProperty));
  if (!props.length) return { blocked: 0, where: [] as BlockedWhere[] };
  const where: BlockedWhere[] = [];
  const t = await channelDb(accountId);
  if (!blocksReady.has(t)) blocksReady.set(t, t.unsafe(BLOCKS_SCHEMA).then(() => undefined).catch((e) => { blocksReady.delete(t); throw e; }));
  await blocksReady.get(t);
  const today = new Date().toISOString().slice(0, 10), to = addDays(today, 365);
  let blocked = 0;
  for (const p of props) try {
    // Repull's calendar, plus Airbnb's own calendar as Repull last read it: nights closed straight in the Airbnb app
    // don't always reach Repull's calendar, so a night closed in either counts.
    let closedRepull = new Map<string, boolean>(), closedAir: Map<string, boolean> | null = null;
    let readOk = false;
    try {
      closedRepull = calendarDays(await repull<unknown>(key, "GET", `/v1/availability/${encodeURIComponent(p.repull_id!)}`, { query: { startDate: today, endDate: to } }));
      readOk = true;
    } catch (e) { console.error("repull calendar read failed", p.id, (e as Error).message); }
    try {
      closedAir = await airbnbCalendar(key, p.repull_id!, today, to);
      if (closedAir?.size) readOk = true;
    } catch (e) { console.error("airbnb calendar read failed", p.id, (e as Error).message); }
    if (!readOk) continue;
    // Airbnb closes everything past the host's booking window; that isn't a block, so a closed run that reaches the
    // end of what Airbnb sent, is longer than 60 nights and starts a whole number of months from today is left out.
    const airShut = new Set<string>();
    if (closedAir?.size) {
      const dates = [...closedAir.keys()].sort();
      const lastDate = dates[dates.length - 1];
      let tail = lastDate;
      while (closedAir.get(tail) === true && closedAir.has(addDays(tail, -1)) && closedAir.get(addDays(tail, -1)) === true) tail = addDays(tail, -1);
      const tailLen = closedAir.get(lastDate) === true ? Math.round((Date.parse(lastDate) - Date.parse(tail)) / 86400_000) + 1 : 0;
      for (const [d, c] of closedAir) if (c && !(tailLen > 60 && windowEdge(today, tail) && d >= tail)) airShut.add(d);
    }
    // Repull's calendar can be closed past the booking window too: the same rule applies to it.
    const repShut = new Set<string>();
    if (closedRepull.size) {
      const dates = [...closedRepull.keys()].sort();
      const lastDate = dates[dates.length - 1];
      let tail = lastDate;
      while (closedRepull.get(tail) === true && closedRepull.get(addDays(tail, -1)) === true) tail = addDays(tail, -1);
      const tailLen = closedRepull.get(lastDate) === true ? Math.round((Date.parse(lastDate) - Date.parse(tail)) / 86400_000) + 1 : 0;
      for (const [d, c] of closedRepull) if (c && !(tailLen > 60 && windowEdge(today, tail) && d >= tail)) repShut.add(d);
    }
    const days: Day[] = [...new Set([...closedRepull.keys(), ...airShut])].map((d) => ({ date: d, available: !(repShut.has(d) || airShut.has(d)) }));
    const covered = new Set<string>();
    const stays = await t<{ check_in: string; check_out: string }[]>`select to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out
      from bookings where property_id = ${p.id} and check_out > ${today} and kind <> 'echo' and not (source = 'repull' and external_id like ${CAL + "%"})`;
    for (const b of stays) for (let d = b.check_in < today ? today : b.check_in; d < b.check_out && d <= to; d = addDays(d, 1)) covered.add(d);
    // Nights TrustiHost itself closed on the site without a stay on this listing (e.g. Best Bookings closing a duplicate
    // listing because its twin is booked) are still shown, so the Calendar matches Airbnb; they just say why.
    const ours = new Set((await t<{ night: string }[]>`select to_char(night, 'YYYY-MM-DD') as night from repull_blocks where property_id = ${p.id} and night >= ${today}`).map((r) => r.night));
    // Nights the host reopened in TrustiHost in the last 20 minutes: the booking sites can take a moment to catch up.
    for (const r of await t<{ night: string }[]>`select to_char(night, 'YYYY-MM-DD') as night from repull_opened where property_id = ${p.id} and at > now() - interval '20 minutes'`) covered.add(r.night);
    // Nights closed on the booking site come in as blocks (IMPORT_SITE_BLOCKS), as do nights TrustiHost closed itself for Best Bookings.
    const shut = days.filter((d) => d.date && (d.available === false || d.availableUnits === 0)).map((d) => d.date!.slice(0, 10))
      .filter((d) => !covered.has(d) && (IMPORT_SITE_BLOCKS || ours.has(d))).sort();
    // Consecutive closed nights become one block.
    const ranges: { from: string; to: string; ours: boolean }[] = [];
    for (const d of shut) { const last = ranges.at(-1), o = ours.has(d); if (last && last.to === d && last.ours === o) last.to = addDays(d, 1); else ranges.push({ from: d, to: addDays(d, 1), ours: o }); }
    const linked = (((await rawProfile(p.id)).repull ?? {}) as Partial<RepullMeta>).channels ?? [];
    const channel = repullChannel(linked[0] ?? "airbnb");
    const keep = ranges.map((r) => CAL + r.from);
    await t`delete from bookings where property_id = ${p.id} and source = 'repull' and external_id like ${CAL + "%"} and check_out > ${today} and not (external_id = any(${keep}))`;
    for (const r of ranges) {
      await t`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, note)
        values (${p.id}, ${channel}, 'repull', ${CAL + r.from}, ${r.from}, ${r.to}, 'blocked', ${r.ours ? "Closed by TrustiHost (a linked listing is booked)" : "Closed on the booking site"})
        on conflict (property_id, source, external_id) do update set check_out = excluded.check_out, channel = excluded.channel, kind = 'blocked', note = excluded.note, updated_at = now()`;
    }
    blocked += shut.length;
    if (shut.length) where.push({ propertyId: p.id, name: p.name, nights: shut.length, first: shut[0] });
  } catch (e) {
    console.error("calendar read failed for a listing", p.id, e);
    void import("./errlog").then(({ logError }) => logError({ accountId, source: "server", page: `Background: reading ${p.name}'s calendar`, message: (e as Error)?.message ?? String(e) })).catch(() => {});
  }
  where.sort((a, b) => a.first.localeCompare(b.first));
  return { blocked, where };
}

/** Adds nights closed on the booking site to one listing's Calendar as blocks (consecutive nights become one block). */
export async function addSiteBlocks(accountId: string, propertyId: string, nightsIn: string[], ours: Set<string>) {
  const t = await channelDb(accountId);
  const linked = (((await rawProfile(propertyId)).repull ?? {}) as Partial<RepullMeta>).channels ?? [];
  const channel = repullChannel(linked[0] ?? "airbnb");
  const ranges: { from: string; to: string; ours: boolean }[] = [];
  for (const d of [...new Set(nightsIn)].sort()) { const last = ranges.at(-1), o = ours.has(d); if (last && last.to === d && last.ours === o) last.to = addDays(d, 1); else ranges.push({ from: d, to: addDays(d, 1), ours: o }); }
  for (const r of ranges) {
    await t`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, note)
      values (${propertyId}, ${channel}, 'repull', ${CAL + r.from}, ${r.from}, ${r.to}, 'blocked', ${r.ours ? "Closed by TrustiHost (a linked listing is booked)" : "Closed on the booking site"})
      on conflict (property_id, source, external_id) do update set check_in = excluded.check_in, check_out = greatest(bookings.check_out, excluded.check_out), kind = 'blocked', note = excluded.note, updated_at = now()`;
  }
}

/**
 * The host unblocked nights that were closed on the booking site itself: open them in Repull (which passes it to
 * Airbnb, Booking.com and Vrbo) and on Airbnb's own calendar, so they can be booked again. Open/closed only.
 */
export type AirbnbSync = { propertyId: string | null; name: string; category: string | null; writable: boolean | null; rid: string | null };
/**
 * Whether Airbnb lets Repull (and so TrustiHost) change each listing's calendar. Airbnb sets this per listing
 * ("sync category"); when it's off, Airbnb ignores every calendar change. Only the host can switch it on, on Airbnb.
 */
export async function airbnbSyncStatus(accountId: string): Promise<{ listings: AirbnbSync[]; raw: string | null }> {
  const acct = await getAccount(accountId);
  const key = await repullCred(acct);
  if (!key) throw new HttpError(400, "Connect your booking sites first (Integrations → Booking sites).");
  const props = await accountProperties(accountId);
  const byRid = new Map(props.filter((p) => p.repull_id).map((p) => [String(p.repull_id), p]));
  const rows = await all<Record<string, unknown>>(key, "/v1/channels/airbnb/listings", {}, 2000);
  const out: AirbnbSync[] = [];
  for (const r of rows) {
    const ids = [r.id, r.listingId, r.listing_id, r.propertyId, r.property_id, r.repullListingId].filter((x) => x != null).map(String);
    const prop = ids.map((i) => byRid.get(i)).find(Boolean) ?? null;
    const conns = (Array.isArray(r.connections) ? r.connections : [r]) as Record<string, unknown>[];
    const cat = conns.map((c) => c.syncCategory ?? c.sync_category).find((x) => x != null);
    const w = conns.map((c) => c.writable).find((x) => typeof x === "boolean") as boolean | undefined;
    const category = cat == null ? null : String(cat);
    out.push({ propertyId: prop?.id ?? null, name: prop?.name ?? String(r.name ?? r.title ?? ids[0] ?? "Airbnb listing"),
      category, writable: typeof w === "boolean" ? w : category ? category !== "none" : null, rid: prop?.repull_id ? String(prop.repull_id) : ids[0] ?? null });
  }
  out.sort((a, b) => Number(a.writable !== false) - Number(b.writable !== false) || a.name.localeCompare(b.name));
  return { listings: out, raw: rows.length ? null : "Repull returned no Airbnb listings." };
}

/**
 * Switches Airbnb sync on for one live listing that Airbnb has as "not connected", the way Repull documents it:
 * needs a Full access Airbnb connection, then "relist" on the listing (no content is sent; the listing stays bookable).
 */
export async function connectAirbnbSync(accountId: string, rid: string) {
  const acct = await getAccount(accountId);
  const key = await repullCred(acct);
  if (!key) throw new HttpError(400, "Repull isn't connected.");
  const conns = await repull<{ data?: Record<string, unknown>[] } | Record<string, unknown>[]>(key, "GET", "/v1/connect").catch(() => null);
  const list = (Array.isArray(conns) ? conns : conns?.data ?? []) as Record<string, unknown>[];
  const air = list.filter((c) => /airbnb/i.test(String(c.provider ?? "")));
  const access = air.map((c) => String(c.accessType ?? c.access_type ?? "")).find(Boolean) ?? "";
  if (air.length && access && !/full/i.test(access))
    throw new HttpError(409, `The Airbnb account is connected to Repull with "${access}" access, which can't switch listings on. Reconnect Airbnb in Repull (Dashboard → Connections) with Full access. Note: Full access makes Instant Book the default, turns Smart Pricing off and moves the account to Airbnb's host-only fee.`);
  const detail = await repull<Record<string, unknown> & { data?: Record<string, unknown> }>(key, "GET", `/v1/channels/airbnb/listings/${encodeURIComponent(rid)}`);
  const d = (detail?.data ?? detail) as Record<string, unknown>;
  const rows = (Array.isArray(d.connections) ? d.connections : Array.isArray(d) ? d : [d]) as Record<string, unknown>[];
  const connId = rows.map((c) => c.airbnbConnectionId ?? c.connectionId ?? c.id).find((x) => typeof x === "number" || (typeof x === "string" && x));
  if (connId == null) throw new HttpError(404, "Repull didn't say which Airbnb connection this listing belongs to.");
  await repull(key, "POST", `/v1/channels/airbnb/listings/${encodeURIComponent(rid)}`, { body: { action: "relist", airbnbConnectionId: connId as number | string } });
  return { ok: true };
}

export async function openSiteNights(accountId: string, propertyId: string, dates: string[]) {
  const acct = await getAccount(accountId);
  const key = await repullCred(acct);
  if (!key) throw new HttpError(400, "Your booking sites aren't connected, so these nights can't be opened from here.");
  const p = (await accountProperties(accountId)).find((x) => x.id === propertyId);
  if (!p?.repull_id) throw new HttpError(400, "This listing isn't connected through your booking sites.");
  const rid = p.repull_id;
  const t = await channelDb(accountId);
  if (!blocksReady.has(t)) blocksReady.set(t, t.unsafe(BLOCKS_SCHEMA).then(() => undefined).catch((e) => { blocksReady.delete(t); throw e; }));
  await blocksReady.get(t);
  const sorted = [...dates].sort();
  // 1. Repull's calendar, which it passes to every connected site.
  for (let i = 0; i < sorted.length; i += 365) checkSynced(await repull<unknown>(key, "PUT", `/v1/availability/${encodeURIComponent(rid)}`, { body: nights(sorted.slice(i, i + 365), true) }));
  // 2. Airbnb's own calendar: a night closed in the Airbnb app is a host block there, which this clears.
  let airbnb: "opened" | "not_on_airbnb" | "failed" = "opened", airbnbError: string | null = null;
  const air = await airbnbWrite(key, rid, sorted, true);
  if (air === "skip") airbnb = "not_on_airbnb";
  else if (air !== "ok") { airbnb = "failed"; airbnbError = air; }
  await t`insert into repull_opened ${t(sorted.map((night) => ({ property_id: propertyId, night })))} on conflict (property_id, night) do update set at = now()`;
  await t`delete from repull_blocks where property_id = ${propertyId} and night = any(${sorted})`;
  // Take these nights off the blocks TrustiHost copied from the booking site, keeping the rest of each block.
  const copied = await t<{ id: string; ci: string; co: string }[]>`select id, to_char(check_in, 'YYYY-MM-DD') as ci, to_char(check_out, 'YYYY-MM-DD') as co from bookings
    where property_id = ${propertyId} and source = 'repull' and external_id like ${CAL + "%"} and note = 'Closed on the booking site'
      and check_in <= ${sorted[sorted.length - 1]} and check_out > ${sorted[0]}`;
  if (copied.length) {
    const drop = new Set(sorted), keep: string[] = [];
    for (const c of copied) for (let d = c.ci; d < c.co; d = addDays(d, 1)) if (!drop.has(d)) keep.push(d);
    await t`delete from bookings where id = any(${copied.map((c) => c.id)})`;
    if (keep.length) await addSiteBlocks(accountId, propertyId, keep, new Set());
  }
  // 3. Read Airbnb back: which of these nights does it still show closed?
  let stillClosed: string[] | null = null;
  if (airbnb !== "not_on_airbnb") {
    try {
      airIds.delete(rid);
      const cal = await airbnbCalendar(key, rid, sorted[0], sorted[sorted.length - 1]);
      if (cal?.size) stillClosed = sorted.filter((d) => cal.get(d) === true);
    } catch { /* reading back is a bonus */ }
  }
  return { opened: sorted.length, airbnb, airbnbError, stillClosed };
}

/* ---------- the whole sync ---------- */

const running = new Map<string, Promise<RepullSync>>();
export type RepullSync = { listings: number; added: number; linked: number; fields: number; photos: { id: string; name: string; waiting: number }[]; imported: number; removed: number; skipped: number; closed: number; blocked: number; blockedWhere?: BlockedWhere[] };

/**
 * Listings, reservations, then the calendar. Runs once at a time per host; a second call waits for the first.
 * `copyPhotos` also copies waiting photos (for background syncs; the Listings page copies them with progress instead).
 */
export function syncRepull(accountId: string, copyPhotos = false): Promise<RepullSync> {
  const busy = running.get(accountId);
  if (busy) return busy;
  const job = (async () => {
    const a = await getAccount(accountId);
    const key = await repullCred(a);
    if (!key) throw new HttpError(400, "Connect a booking site first.");
    const s = await db();
    try {
      // First match the listings switched on in Repull to what the host pays for, so newly switched-on ones import now.
      await import("./repull-slots").then((m) => m.balanceRepull(accountId, key)).catch((e) => console.error("repull slots failed", e));
      // A host who isn't paying (cancelled, unpaid) has had everything switched off: nothing more to read for them.
      const now = await getAccount(accountId);
      if (now && !paidForBookingSites(now) && !decrypt(now.repull_api_key_enc)?.trim()) {
        await s`update accounts set repull_synced_at = now() where id = ${accountId}`;
        return { listings: 0, added: 0, linked: 0, fields: 0, photos: [], imported: 0, removed: 0, skipped: 0, closed: 0, blocked: 0 };
      }
      const l = await syncListings(accountId, key);
      const r = await syncReservations(accountId, key, !!a!.repull_synced_at);
      const c = await pushCalendar(accountId, key).catch((e) => { console.error("repull calendar push failed", e); return { closed: 0 }; });
      const cal = await pullCalendar(accountId, key).catch((e) => { console.error("repull calendar read failed", e); return { blocked: 0, where: [] as BlockedWhere[] }; });
      await s`update accounts set repull_synced_at = now(), repull_error = null where id = ${accountId}`;
      if (!a!.repull_webhook_id?.startsWith(HOOK_V)) await ensureWebhook(accountId);
      if (copyPhotos && l.photos.length) await importWaitingPhotos(accountId, l.photos);
      return { ...l, ...r, closed: c.closed, blocked: cal.blocked, blockedWhere: cal.where };
    } catch (e) {
      await s`update accounts set repull_error = ${(e as Error).message.slice(0, 300)} where id = ${accountId}`;
      throw e;
    }
  })().finally(() => running.delete(accountId));
  running.set(accountId, job);
  return job;
}

/** For the 30-minute check: hosts with Repull whose last sync is older than `minutes`. */
export async function staleRepullAccounts(minutes = 25) {
  const s = await db();
  const rows = await s<(Account & { repull_on?: number | null })[]>`select * from accounts where (repull_api_key_enc is not null or is_owner or repull_workspace_id is not null)
    and (repull_synced_at is null or repull_synced_at < now() - make_interval(mins => ${minutes}))`;
  // Hosts who stopped paying are still checked until everything of theirs is switched off (and their Stripe status is
  // re-read each time, in case they paid again); after that, once a day.
  const day = Date.now() - 864e5;
  return rows.filter((a) => repullConfigured(a) && (paidForBookingSites(a) || !!decrypt(a.repull_api_key_enc)?.trim() || (a.repull_on ?? 1) > 0
    || !a.repull_synced_at || +a.repull_synced_at < day)).map((a) => a.id);
}

/** Every host with Repull set up (for the inbox check). */
export async function repullAccounts() {
  const s = await db();
  const rows = await s<Account[]>`select * from accounts where repull_api_key_enc is not null or is_owner or repull_workspace_id is not null`;
  return rows.filter((a) => repullConfigured(a)).map((a) => a.id);
}


/** Sends this listing's calendar to the booking sites now, then reads Airbnb back for these nights. */
export async function pushListingNow(accountId: string, propertyId: string, checkIn: string, checkOut: string, closed: boolean) {
  const r = await pushCalendar(accountId, undefined, [propertyId]).catch((e) => ({ closed: 0, opened: 0, failed: 1, error: (e as Error).message, airbnbError: undefined, off: undefined }));
  const nights: string[] = [];
  const today = new Date().toISOString().slice(0, 10);
  for (let d = checkIn < today ? today : checkIn; d < checkOut && nights.length < 120; ) { nights.push(d); const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10); }
  const off = await airbnbMismatch(accountId, propertyId, nights, closed).catch(() => null);
  return { sitesError: r.error ?? r.airbnbError ?? (r.off === "not_allowed" ? "You chose not to let TrustiHost change the booking sites (Integrations)." : null), airbnbOff: off };
}