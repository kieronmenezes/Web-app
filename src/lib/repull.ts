import { randomBytes } from "node:crypto";
import { db } from "./db";
import { slugify } from "./http";
import { HttpError } from "./auth";
import { decrypt, encrypt } from "./crypto";
import { getAccount, syncQuantity, type Account } from "./billing";
import { accountProperties, channelDb } from "./channels";
import { AMENITIES } from "./hostaway";
import { fillProfile, rawProfile } from "./property-profile-server";
import { mainOrigin } from "./domains";

/**
 * Repull (api.repull.dev): one connection to Airbnb, Booking.com, Vrbo, Plum Guide and several property
 * management systems. Each host uses their own Repull API key (entered in the Channel Manager, stored
 * encrypted). TrustiHost's own account can instead use REPULL_API_KEY from the environment.
 *
 * What we do with it:
 *  - Connect: open Repull's hosted page where the host links Airbnb / Booking.com / Vrbo / etc.
 *  - Listings: each Repull listing becomes (or is linked to) a property, filling empty details only.
 *  - Reservations: imported into the calendar with guest name, email, phone, guests and price.
 *  - Updates: Repull calls the host's private link when something changes; we then re-read from the API
 *    (we never trust what the call itself says), and a 30-minute check catches anything missed.
 */

const API = (process.env.REPULL_API_BASE || "https://api.repull.dev").replace(/\/$/, ""); // REPULL_API_BASE is only for tests
const ENV_NAMES = ["REPULL_API_KEY", "REPULL_KEY", "REPULL_SECRET_KEY", "REPULL_TOKEN"];
const HOOK_EVENTS = ["reservation.created", "reservation.updated", "reservation.cancelled", "listing.created", "listing.updated", "account.created", "account.disconnected"];

/** The Repull key for a host: their own, or (TrustiHost's own account only) the environment's. */
export function repullKey(a?: Account | null): string | undefined {
  const own = decrypt(a?.repull_api_key_enc)?.trim();
  if (own) return own;
  return a?.is_owner ? ENV_NAMES.map((n) => process.env[n]?.trim()).find(Boolean) : undefined;
}
export const repullConfigured = (a?: Account | null) => !!repullKey(a);
export const repullFromEnv = (a?: Account | null) => !!a?.is_owner && !decrypt(a?.repull_api_key_enc) && !!repullKey(a);

type Query = Record<string, string | number | boolean | undefined>;

/** One call to the Repull API. Retries briefly when Repull is busy. */
export async function repull<T>(key: string, method: string, path: string, opts: { query?: Query; body?: unknown } = {}): Promise<T> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method, cache: "no-store", signal: AbortSignal.timeout(25_000),
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      if (attempt < 2) { await new Promise((r) => setTimeout(r, 500 * (attempt + 1))); continue; }
      throw new HttpError(502, "Couldn't reach Repull. Please try again in a minute.");
    }
    if (res.ok) { const t = await res.text(); return (t ? JSON.parse(t) : undefined) as T; }
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      const wait = Number(res.headers.get("retry-after"));
      await new Promise((r) => setTimeout(r, Number.isFinite(wait) && wait > 0 ? Math.min(wait, 10) * 1000 : 700 * (attempt + 1)));
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new HttpError(400, "Repull didn't accept the API key. Check it in your Repull dashboard and save it again.");
    let detail = "";
    try { const j = (await res.json()) as { error?: { message?: string } | string; message?: string }; detail = (typeof j.error === "string" ? j.error : j.error?.message) || j.message || ""; } catch { /* not json */ }
    throw new HttpError(502, `Repull said no (status ${res.status})${detail ? `: ${String(detail).slice(0, 200)}` : "."}`);
  }
}

type Page<T> = { data?: T[]; pagination?: { nextCursor?: string | null; hasMore?: boolean } };
async function all<T>(key: string, path: string, query: Query = {}, max = 5000): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 100 && out.length < max; i++) {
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
  await repull(key, "GET", "/v1/connect"); // throws a clear message if Repull refuses the key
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
}

/** The host's private link Repull calls when something changes. */
export function hookUrl(token: string) {
  const base = mainOrigin();
  return base ? `${base}/api/repull/hook/${token}` : null;
}

/** Registers the private update link with Repull (only on a public https address; local test servers can't be reached). */
export async function ensureWebhook(accountId: string) {
  const a = await getAccount(accountId);
  const key = repullKey(a);
  if (!a || !key || a.repull_webhook_id) return;
  const s = await db();
  let token = a.repull_hook_token;
  if (!token) { token = randomBytes(24).toString("base64url"); await s`update accounts set repull_hook_token = ${token} where id = ${accountId}`; }
  const url = hookUrl(token);
  if (!url || !url.startsWith("https://") || /localhost|127\.0\.0\.1/.test(url)) return;
  try {
    const w = await repull<{ id?: string | number }>(key, "POST", "/v1/webhooks", { body: { url, events: HOOK_EVENTS, description: "TrustiHost calendar and guests" } });
    if (w?.id !== undefined) await s`update accounts set repull_webhook_id = ${String(w.id)} where id = ${accountId}`;
  } catch (e) { console.error("repull webhook setup failed", accountId, e); /* the 30-minute check still keeps things in step */ }
}

async function dropWebhook(a: Account | null) {
  const key = repullKey(a);
  if (!a?.repull_webhook_id || !key) return;
  await repull(key, "DELETE", `/v1/webhooks/${encodeURIComponent(a.repull_webhook_id)}`).catch(() => undefined);
}

/* ---------- connecting booking sites ---------- */

export async function repullConnections(accountId: string) {
  const key = repullKey(await getAccount(accountId));
  if (!key) return [];
  const r = await repull<{ data?: Connection[] }>(key, "GET", "/v1/connect");
  return (r.data ?? []).map((c) => ({ id: String(c.id ?? ""), provider: c.provider ?? "", status: c.status ?? "", name: c.host?.displayName ?? null, avatar: c.host?.avatarUrl ?? null, since: c.createdAt ?? null }));
}

/** A one-time Repull page where the host picks a booking site and signs in to it. */
export async function connectSession(accountId: string, returnTo: string, provider?: string) {
  const key = repullKey(await getAccount(accountId));
  if (!key) throw new HttpError(400, "Add your Repull API key first.");
  const body = { redirectUrl: returnTo, state: accountId.slice(0, 8), ...(provider ? { allowedProviders: [provider] } : {}) };
  const r = await repull<{ url?: string }>(key, "POST", "/v1/connect", { body });
  if (!r?.url || !/^https:\/\//.test(r.url)) throw new HttpError(502, "Repull didn't return a sign-in page. Please try again.");
  return r.url;
}

export async function disconnectProvider(accountId: string, provider: string) {
  if (!/^[a-z0-9._-]{2,40}$/.test(provider)) throw new HttpError(400, "Unknown booking site.");
  const key = repullKey(await getAccount(accountId));
  if (!key) throw new HttpError(400, "Repull isn't connected.");
  await repull(key, "DELETE", `/v1/connect/${encodeURIComponent(provider)}`);
}

/* ---------- listings ---------- */

type Listing = {
  id?: string | number; name?: string; address?: { street?: string | null; city?: string | null } | null; thumbnailUrl?: string | null; status?: string;
  channels?: { platform?: string; externalId?: string; active?: boolean }[];
  amenities?: { amenityKey?: string; name?: string }[];
  content?: { title?: string | null; summary?: string | null; description?: string | null; space?: string | null; houseRules?: string | null; transit?: string | null; gettingAround?: string | null; amenities?: string[] } | null;
  details?: { propertyType?: string | null; roomTypeCategory?: string | null; bedrooms?: number | null; bathrooms?: string | number | null; beds?: number | null; personCapacity?: number | null;
    checkInTimeStart?: string | null; checkInTimeEnd?: string | null; checkOutTime?: string | null; minNights?: number | null; maxNights?: number | null;
    wifiNetwork?: string | null; wifiPassword?: string | null; directions?: string | null } | null;
};

const txt = (v: unknown, max = 4000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const pos = (v: unknown) => { const n = typeof v === "string" ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null; };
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
  const names = [...(l.content?.amenities ?? []), ...(l.amenities ?? []).map((a) => a.name || (a.amenityKey ?? "").replace(/_/g, " "))].filter(Boolean) as string[];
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
    essentials: { listing_title: txt(c.title, 120), summary: txt(c.description, 5000) ?? txt([c.summary, c.space].filter(Boolean).join("\n\n"), 5000),
      type: ROOM[room] ?? null, bedrooms: typeof d.bedrooms === "number" ? d.bedrooms : null, beds: pos(d.beds), bathrooms: pos(d.bathrooms), sleeps: pos(d.personCapacity) },
    arrival: { checkin_from: hour(d.checkInTimeStart), checkin_until: hour(d.checkInTimeEnd), checkout_by: hour(d.checkOutTime),
      arrival_steps: txt(d.directions), wifi_name: txt(d.wifiNetwork, 200), wifi_password: txt(d.wifiPassword, 200) },
    location: { getting_there: txt(c.transit) ?? txt(c.gettingAround) },
    amenities: { list: [...amen], extra: other.length ? [...new Set(other)].join(", ").slice(0, 300) : null },
    rules: { pets, house_rules: txt(c.houseRules) },
    general: { min_stay: pos(d.minNights), max_stay: pos(d.maxNights) },
  };
}

/** Brings Repull listings in as properties, linking ones that already exist with the same name (e.g. added by hand or from Hostaway). */
async function syncListings(accountId: string, key: string) {
  const listings = await all<Listing>(key, "/v1/listings", { include: "content,details,amenities" }, 2000);
  const s = await db();
  let added = 0, linked = 0, fields = 0;
  for (const l of listings) {
    if (l.id === undefined || l.status === "archived") continue;
    const rid = String(l.id);
    const name = (txt(l.name, 120) || txt(l.content?.title, 120) || `Listing ${rid}`)!;
    const city = txt(l.address?.city, 80) ?? "", address = txt(l.address?.street, 200) ?? "";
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
    const prev = ((await rawProfile(p.id)).repull ?? {}) as Record<string, unknown>;
    fields += await fillProfile(p.id, profilePatch(l), { repull: { ...prev, id: rid, channels: (l.channels ?? []).filter((c) => c.active !== false).map((c) => c.platform).filter(Boolean), thumbnail: l.thumbnailUrl ?? null, synced_at: new Date().toISOString() } });
  }
  if (added) await syncQuantity(accountId);
  return { listings: listings.length, added, linked, fields };
}

/* ---------- reservations ---------- */

type Reservation = {
  id: string | number; listingId: string | number; checkIn: string; checkOut: string; status: string; source?: string | null; platform?: string | null; confirmationCode?: string;
  guestName?: string | null; primaryGuest?: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null } | null;
  occupancy?: { total?: number | null; adults?: number | null; children?: number | null } | null;
  financials?: { totalPrice?: number | null; currency?: string | null } | null; totalPrice?: string; currency?: string;
};

const CHANNELS: [RegExp, string][] = [[/airbnb/i, "airbnb"], [/booking/i, "booking"], [/vrbo|homeaway/i, "vrbo"], [/expedia/i, "expedia"], [/google/i, "google"], [/plum/i, "plumguide"], [/direct|website|owner/i, "direct"]];
const channelOf = (r: Reservation) => CHANNELS.find(([re]) => re.test(r.source || r.platform || ""))?.[1] ?? "other";
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

async function syncReservations(accountId: string, key: string) {
  const props = await accountProperties(accountId);
  const byRepull = new Map(props.filter((p) => p.repull_id).map((p) => [String(p.repull_id), p.id]));
  if (!byRepull.size) return { imported: 0, removed: 0, skipped: 0 };
  const t = await channelDb(accountId);
  const today = new Date().toISOString().slice(0, 10);
  const rows = await all<Reservation>(key, "/v1/reservations", { check_out_after: addDays(today, -60) }, 10000);
  let imported = 0, removed = 0, skipped = 0;
  for (const r of rows) {
    const propertyId = byRepull.get(String(r.listingId));
    const ci = r.checkIn?.slice(0, 10), co = r.checkOut?.slice(0, 10);
    if (!propertyId || !ci || !co || co <= ci) { skipped++; continue; }
    const ext = String(r.id);
    if (r.status === "cancelled" || r.status === "pending") {
      removed += (await t`delete from bookings where property_id = ${propertyId} and source = 'repull' and external_id = ${ext}`).count;
      continue;
    }
    const g = r.primaryGuest ?? {};
    const name = (txt(r.guestName, 120) ?? txt([g.firstName, g.lastName].filter(Boolean).join(" "), 120));
    const owner = /owner/i.test(r.source || r.platform || "");
    const guests = r.occupancy?.total ?? ((r.occupancy?.adults ?? 0) + (r.occupancy?.children ?? 0) || null);
    const total = r.financials?.totalPrice ?? (r.totalPrice ? Number(r.totalPrice) : null);
    const currency = (r.financials?.currency ?? r.currency ?? null)?.toUpperCase().slice(0, 3) ?? null;
    await t`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, guest_name, guests, total, currency, guest_email, guest_phone)
      values (${propertyId}, ${channelOf(r)}, 'repull', ${ext}, ${ci}, ${co}, ${owner ? "blocked" : "booking"}, ${name}, ${guests}, ${Number.isFinite(total) ? total : null}, ${currency},
        ${txt(g.email, 160)}, ${txt(g.phone, 40)})
      on conflict (property_id, source, external_id) do update set channel = excluded.channel, check_in = excluded.check_in, check_out = excluded.check_out, kind = excluded.kind,
        guest_name = excluded.guest_name, guests = excluded.guests, total = excluded.total, currency = excluded.currency,
        guest_email = coalesce(excluded.guest_email, bookings.guest_email), guest_phone = coalesce(excluded.guest_phone, bookings.guest_phone), updated_at = now()`;
    imported++;
  }
  return { imported, removed, skipped };
}

/* ---------- the whole sync ---------- */

const running = new Map<string, Promise<RepullSync>>();
export type RepullSync = { listings: number; added: number; linked: number; fields: number; imported: number; removed: number; skipped: number };

/** Listings then reservations. Runs once at a time per host; a second call waits for the first. */
export function syncRepull(accountId: string): Promise<RepullSync> {
  const busy = running.get(accountId);
  if (busy) return busy;
  const job = (async () => {
    const a = await getAccount(accountId);
    const key = repullKey(a);
    if (!key) throw new HttpError(400, "Add your Repull API key first.");
    const s = await db();
    try {
      const l = await syncListings(accountId, key);
      const r = await syncReservations(accountId, key);
      await s`update accounts set repull_synced_at = now(), repull_error = null where id = ${accountId}`;
      if (!a!.repull_webhook_id) await ensureWebhook(accountId);
      return { ...l, ...r };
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
  const rows = await s<Account[]>`select * from accounts where (repull_api_key_enc is not null or is_owner)
    and (repull_synced_at is null or repull_synced_at < now() - make_interval(mins => ${minutes}))`;
  return rows.filter((a) => repullConfigured(a)).map((a) => a.id);
}
