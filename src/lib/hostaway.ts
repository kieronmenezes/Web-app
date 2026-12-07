import { db } from "./db";
import { slugify } from "./http";
import { HttpError } from "./auth";
import { decrypt } from "./crypto";
import { getAccount, syncQuantity, type Account } from "./billing";
import { randomBytes } from "node:crypto";
import { fillProfile, pdb, rawProfile } from "./property-profile-server";

/**
 * Pulls listings from Hostaway into the properties list.
 * Needs HOSTAWAY_ACCOUNT_ID and HOSTAWAY_API_KEY (Hostaway: Settings → Hostaway API → Create).
 * Also copies each listing's details (description, rooms, times, amenities, prices) into its settings,
 * filling only empty fields, and its photos (see importHostawayPhotos). Anything typed in the portal is kept.
 */

const API = process.env.HOSTAWAY_API_BASE || "https://api.hostaway.com/v1"; // HOSTAWAY_API_BASE is only for tests
export const HOSTAWAY_API = API;

const ID_NAMES = ["HOSTAWAY_ACCOUNT_ID", "HOSTAWAY_ACCOUNTID", "HOSTAWAY_ACCOUNT", "HOSTAWAY_CLIENT_ID", "HOSTAWAY_ID"];
const KEY_NAMES = ["HOSTAWAY_API_KEY", "HOSTAWAY_APIKEY", "HOSTAWAY_API", "HOSTAWAY_KEY", "HOSTAWAY_API_SECRET", "HOSTAWAY_CLIENT_SECRET", "HOSTAWAY_SECRET"];
const first = (names: string[]) => names.map((n) => process.env[n]?.trim()).find((v) => !!v);

/** Hostaway credentials from the environment (TrustiHost's own account), accepting common spellings. */
function envCreds() {
  return { accountId: first(ID_NAMES), apiKey: first(KEY_NAMES) };
}
/** A host's own Hostaway details (entered on the Properties page), falling back to the environment for TrustiHost. */
export function hostawayCreds(a?: Account | null) {
  const own = { accountId: a?.hostaway_account_id?.trim() || undefined, apiKey: decrypt(a?.hostaway_api_key_enc) || undefined };
  if (own.accountId && own.apiKey) return own;
  return a && !a.is_owner ? own : envCreds();
}
export const hostawayConfigured = (a?: Account | null) => { const c = hostawayCreds(a); return !!(c.accountId && c.apiKey); };

/** For admins: which Hostaway setting NAMES this deployment can see (never values), and what's missing. */
export function hostawayDiagnosis() {
  const c = envCreds();
  return {
    found: Object.keys(process.env).filter((k) => /HOSTAWAY/i.test(k) && process.env[k]?.trim()).sort(),
    missing: [!c.accountId && "HOSTAWAY_ACCOUNT_ID", !c.apiKey && "HOSTAWAY_API_KEY"].filter(Boolean) as string[],
  };
}

export async function accessToken(creds: { accountId?: string; apiKey?: string }): Promise<string> {
  const res = await fetch(`${API}/accessTokens`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-control": "no-cache" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: creds.accountId!,
      client_secret: creds.apiKey!,
      scope: "general",
    }),
  });
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "Hostaway rejected the Account ID or API key. Check them and connect again.");
  if (!res.ok) throw new HttpError(502, `Hostaway didn't respond normally (status ${res.status}). Try again in a few minutes.`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new HttpError(502, "Hostaway didn't return an access token.");
  return data.access_token;
}

type Img = { id?: number | string; url?: string; caption?: string; airbnbCaption?: string; sortOrder?: number };
type Listing = {
  id: number | string; name?: string; internalListingName?: string; externalListingName?: string; city?: string; address?: string; street?: string;
  description?: string; airbnbSummary?: string; airbnbSpace?: string; airbnbTransit?: string; houseRules?: string; keyPickup?: string; specialInstruction?: string;
  doorSecurityCode?: string; zipcode?: string; country?: string; lat?: number; lng?: number; roomType?: string;
  bedroomsNumber?: number; bedsNumber?: number; bathroomsNumber?: number; personCapacity?: number; squareMeters?: number;
  checkInTimeStart?: number; checkInTimeEnd?: number; checkOutTime?: number; wifiUsername?: string; wifiPassword?: string;
  price?: number; currencyCode?: string; cleaningFee?: number; priceForExtraPerson?: number; guestsIncluded?: number; refundableDamageDeposit?: number;
  minNights?: number; maxNights?: number; maxPetsAllowed?: number;
  listingAmenities?: { amenityName?: string }[]; listingImages?: Img[];
};

/** Hostaway amenity names → TrustiHost's amenity list. Anything unmatched goes in "Anything else". */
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
const hour = (h?: number) => (typeof h === "number" && h >= 0 && h <= 23 ? `${String(Math.floor(h)).padStart(2, "0")}:00` : null);
const num = (v?: number) => (typeof v === "number" && v > 0 ? v : null);
const txt = (v?: string, max = 4000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const ROOM_TYPES: Record<string, string> = { entire_home: "Entire home", private_room: "Private room", shared_room: "Shared room" };

/** One Hostaway listing as TrustiHost settings, tab by tab. */
function profilePatch(l: Listing) {
  const amen = new Set<string>(); const other: string[] = [];
  let pets: string | null = null;
  for (const a of l.listingAmenities ?? []) {
    const name = (a.amenityName ?? "").trim(); if (!name) continue;
    if (/pets allowed/i.test(name)) { pets = "Allowed"; continue; }
    const hit = AMENITIES.filter(([re]) => re.test(name)).map(([, v]) => v);
    if (hit.length) hit.forEach((h) => amen.add(h)); else other.push(name);
  }
  if (num(l.maxPetsAllowed)) pets = "Allowed";
  const summary = txt(l.description, 5000) ?? txt([l.airbnbSummary, l.airbnbSpace].filter(Boolean).join("\n\n"), 5000);
  return {
    essentials: { listing_title: txt(l.externalListingName, 120), summary, type: ROOM_TYPES[l.roomType ?? ""] ?? null,
      bedrooms: l.bedroomsNumber ?? null, beds: num(l.bedsNumber), bathrooms: num(l.bathroomsNumber), sleeps: num(l.personCapacity), size_sqm: num(l.squareMeters) },
    arrival: { checkin_from: hour(l.checkInTimeStart), checkin_until: hour(l.checkInTimeEnd), checkout_by: hour(l.checkOutTime),
      arrival_steps: txt(l.specialInstruction), wifi_name: txt(l.wifiUsername, 200), wifi_password: txt(l.wifiPassword, 200) },
    location: { postcode: txt(l.zipcode, 12), country: txt(l.country, 60), getting_there: txt(l.airbnbTransit) },
    amenities: { list: [...amen], extra: other.length ? other.join(", ").slice(0, 300) : null },
    rules: { pets, house_rules: txt(l.houseRules) },
    base: { nightly: num(l.price), currency: l.currencyCode ?? null },
    guests: { included: num(l.guestsIncluded), extra_fee: num(l.priceForExtraPerson) },
    fees: { cleaning: num(l.cleaningFee) },
    deposit: { amount: num(l.refundableDamageDeposit) },
    general: { min_stay: num(l.minNights), max_stay: num(l.maxNights) },
    access: { key_location: txt(l.keyPickup, 200), lockbox: txt(l.doorSecurityCode, 40) },
  };
}

const photoList = (l: Listing) => (l.listingImages ?? [])
  .filter((i) => typeof i.url === "string" && (/^https:\/\//i.test(i.url) || (!!process.env.HOSTAWAY_API_BASE && /^http:\/\/127\.0\.0\.1:/.test(i.url))))
  .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
  .map((i) => ({ id: String(i.id ?? i.url), url: i.url!, caption: (i.caption || i.airbnbCaption || "").trim().slice(0, 140) }));

export type HostawayMeta = { id: string; lat?: number; lng?: number; images: { id: string; url: string; caption: string }[]; imported: string[]; synced_at: string };

export async function syncHostaway(accountId: string) {
  const a = await getAccount(accountId);
  if (!hostawayConfigured(a)) throw new HttpError(400, "Hostaway isn't connected yet. Enter your Hostaway Account ID and API key first.");
  const token = await accessToken(hostawayCreds(a));
  const listings: Listing[] = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const res = await fetch(`${API}/listings?limit=100&offset=${offset}&includeResources=1`, { headers: { Authorization: `Bearer ${token}`, "Cache-control": "no-cache" } });
    if (!res.ok) throw new HttpError(502, `Hostaway listings request failed (status ${res.status}).`);
    const data = (await res.json()) as { result?: Listing[] };
    const page = data.result ?? [];
    listings.push(...page);
    if (page.length < 100) break;
  }

  const s = await db();
  let added = 0, updated = 0, fields = 0;
  const photos: { id: string; name: string; waiting: number }[] = [];
  for (const l of listings) {
    const hostawayId = String(l.id);
    const name = (l.name || l.externalListingName || l.internalListingName || `Listing ${hostawayId}`).trim().slice(0, 120);
    const city = (l.city || "").trim().slice(0, 80);
    const address = (l.address || l.street || "").trim().slice(0, 200);
    let [p] = await s<{ id: string }[]>`select id from properties where account_id = ${accountId} and hostaway_id = ${hostawayId}`;
    if (p) {
      // Keep anything typed in TrustiHost: only fill the name, town and address when they're empty.
      await s`update properties set name = case when name = '' then ${name} else name end,
        city = case when city = '' then ${city} else city end, address = case when address = '' then ${address} else address end where id = ${p.id}`;
      updated++;
    } else {
      let slug = slugify(name);
      const taken = await s`select 1 from properties where slug = ${slug}`;
      if (taken.length) slug = `${slug}-${hostawayId}`.slice(0, 70);
      [p] = await s<{ id: string }[]>`insert into properties (account_id, name, slug, city, address, hostaway_id) values (${accountId}, ${name}, ${slug}, ${city}, ${address}, ${hostawayId}) returning id`;
      added++;
    }
    const prev = ((await rawProfile(p.id)).hostaway ?? {}) as Partial<HostawayMeta>;
    const images = photoList(l);
    const meta: HostawayMeta = { id: hostawayId, lat: l.lat, lng: l.lng, images: images.length || l.listingImages ? images : prev.images ?? [], imported: prev.imported ?? [], synced_at: new Date().toISOString() };
    fields += await fillProfile(p.id, profilePatch(l), { hostaway: meta });
    const waiting = meta.images.filter((i) => !meta.imported.includes(i.id)).length;
    if (waiting) photos.push({ id: p.id, name, waiting });
  }
  await syncQuantity(accountId);
  return { total: listings.length, added, updated, fields, photos };
}

const MAX_PHOTOS = 40;
const MAX_BYTES = 15 * 1024 * 1024;

/** Download one picture and make it a sensible size for the web. */
async function fetchPhoto(url: string): Promise<{ data: Buffer; type: string } | null> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctl.signal, redirect: "follow" });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) return null;
    try {
      const sharp = (await import("sharp")).default;
      const out = await sharp(buf).rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
      return { data: out, type: "image/jpeg" };
    } catch {
      return buf.length <= 4 * 1024 * 1024 ? { data: buf, type: type === "image/jpg" ? "image/jpeg" : type } : null;
    }
  } catch { return null; } finally { clearTimeout(t); }
}

/**
 * Copy a listing's Hostaway photos into TrustiHost, a batch at a time so each request stays short.
 * Photos already copied are never copied again, even if the host deleted them here.
 */
export async function importHostawayPhotos(accountId: string, propertyId: string) {
  const s = await pdb();
  const [p] = await s<{ id: string }[]>`select id from properties where id = ${propertyId} and account_id = ${accountId}`;
  if (!p) throw new HttpError(404, "That listing doesn't exist.");
  const data = await rawProfile(propertyId);
  const meta = data.hostaway as HostawayMeta | undefined;
  if (!meta) return { added: 0, left: 0, failed: 0 };
  const todo = meta.images.filter((i) => !meta.imported.includes(i.id));
  const [{ n, top }] = await s<{ n: number; top: number }[]>`select count(*)::int as n, coalesce(max(position), -1)::int as top from property_photos where property_id = ${propertyId}`;
  const room = Math.max(0, MAX_PHOTOS - n);
  const batch = todo.slice(0, Math.min(8, room));
  const got = await Promise.all(batch.map((i) => fetchPhoto(i.url)));
  let added = 0, failed = 0, pos = top + 1;
  for (const [k, img] of batch.entries()) {
    const g = got[k];
    if (g) {
      await s`insert into property_photos (key, property_id, position, data, type, caption, source)
        values (${randomBytes(12).toString("hex")}, ${propertyId}, ${pos++}, ${g.data}, ${g.type}, ${img.caption}, ${"hostaway:" + img.id})`;
      added++;
    } else failed++;
    meta.imported.push(img.id);
  }
  // When there's no room left, stop: the rest are skipped rather than waiting for ever.
  if (!room) for (const i of todo) meta.imported.push(i.id);
  await fillProfile(propertyId, {}, { hostaway: meta });
  const left = room ? meta.images.filter((i) => !meta.imported.includes(i.id)).length : 0;
  return { added, left, failed, full: !room || (room - added <= 0 && left > 0) };
}
