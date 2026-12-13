import { db } from "./db";
import { rawProfile } from "./property-profile-server";
import { researchLocalGuide } from "./ai";

/**
 * A short guide to real places near each home (supermarkets, restaurants, transport...), researched once with
 * web search from the listing's address and postcode, kept for 60 days, and given to the AI when it writes or
 * improves replies to that home's guests. Looked up again if the address changes.
 */

const MAX_AGE_DAYS = 60;
let ready: Promise<unknown> | null = null;
async function table() {
  const s = await db();
  ready ??= s.unsafe(`create table if not exists property_local_guides (
    property_id uuid primary key references properties(id) on delete cascade,
    location text not null,
    guide text,
    status text not null default 'working',   -- working | ready | failed
    updated_at timestamptz not null default now()
  )`);
  await ready;
  return s;
}

/** The home's address as one line, or null when there isn't enough to place it. */
export async function homeLocation(propertyId: string): Promise<{ line: string; city: string; about: string } | null> {
  const s = await db();
  const [p] = await s<{ name: string; address: string; city: string }[]>`select name, address, city from properties where id = ${propertyId}`;
  if (!p) return null;
  const prof = await rawProfile(propertyId).catch(() => ({} as Record<string, Record<string, unknown>>));
  const loc = (prof as Record<string, Record<string, unknown>>).location ?? {};
  const rp = (prof as Record<string, Record<string, unknown>>).repull ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const address = str(loc.address) || p.address, city = str(loc.city) || p.city;
  const parts = [address, str(loc.area), city, str(loc.postcode), str(loc.country) || "United Kingdom"].filter(Boolean);
  const pin = (prof as Record<string, Record<string, unknown>>).pin ?? {};
  const lat = Number(rp.lat ?? pin.lat), lng = Number(rp.lng ?? pin.lng);
  const pinText = Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? ` (map position ${lat.toFixed(4)}, ${lng.toFixed(4)})` : "";
  if (!address && !str(loc.postcode) && !pinText && !city) return null;
  // What the booking-site listing (imported from Airbnb through Repull) already says about the area.
  const ess = (prof as Record<string, Record<string, unknown>>).essentials ?? {};
  const about = [str(loc.getting_there) && `Getting there: ${str(loc.getting_there)}`, str(ess.summary) && `Listing description: ${str(ess.summary)}`]
    .filter(Boolean).join("\n").slice(0, 3000);
  return { line: `${p.name}, ${[...new Set(parts)].join(", ")}${pinText}`, city, about };
}

/**
 * The saved guide for a home, or null. With `research`, looks it up now when it's missing, out of date or the
 * address changed (this takes a while: call it from background work, not while someone waits).
 */
export async function localGuide(propertyId: string | null, research = false): Promise<string | null> {
  if (!propertyId) return null;
  const s = await table();
  const where = await homeLocation(propertyId);
  if (!where) return null;
  const [g] = await s<{ location: string; guide: string | null; status: string; updated_at: Date }[]>`
    select location, guide, status, updated_at from property_local_guides where property_id = ${propertyId}`;
  const fresh = g && g.location === where.line && Date.now() - g.updated_at.getTime() < MAX_AGE_DAYS * 86400_000;
  if (fresh && g.status === "ready") return g.guide;
  const busy = g?.status === "working" && Date.now() - g.updated_at.getTime() < 3 * 60_000;
  const failedRecently = fresh && g.status === "failed" && Date.now() - g.updated_at.getTime() < 6 * 3600_000;
  if (!research || busy || failedRecently) return g?.location === where.line ? g.guide : null;
  // Claim the lookup so two drafts don't both search.
  const [claim] = await s`
    insert into property_local_guides (property_id, location, status, updated_at) values (${propertyId}, ${where.line}, 'working', now())
    on conflict (property_id) do update set location = excluded.location, status = 'working', updated_at = now()
      where property_local_guides.status <> 'working' or property_local_guides.updated_at < now() - interval '3 minutes'
    returning property_id`;
  if (!claim) return null;
  const guide = await researchLocalGuide({ location: where.line, city: where.city, about: where.about });
  await s`update property_local_guides set guide = coalesce(${guide}, guide), status = ${guide ? "ready" : "failed"}, updated_at = now()
    where property_id = ${propertyId}`;
  return guide;
}
