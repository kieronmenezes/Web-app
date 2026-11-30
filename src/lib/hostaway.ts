import { db } from "./db";
import { slugify } from "./http";
import { HttpError } from "./auth";

/**
 * Pulls listings from Hostaway into the properties list.
 * Needs HOSTAWAY_ACCOUNT_ID and HOSTAWAY_API_KEY (Hostaway: Settings → Hostaway API → Create).
 * Property notes written in the portal are never overwritten.
 */

const API = "https://api.hostaway.com/v1";

export const hostawayConfigured = () => !!(process.env.HOSTAWAY_ACCOUNT_ID && process.env.HOSTAWAY_API_KEY);

async function accessToken(): Promise<string> {
  const res = await fetch(`${API}/accessTokens`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-control": "no-cache" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.HOSTAWAY_ACCOUNT_ID!,
      client_secret: process.env.HOSTAWAY_API_KEY!,
      scope: "general",
    }),
  });
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "Hostaway rejected the Account ID or API key. Check HOSTAWAY_ACCOUNT_ID and HOSTAWAY_API_KEY.");
  if (!res.ok) throw new HttpError(502, `Hostaway didn't respond normally (status ${res.status}). Try again in a few minutes.`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new HttpError(502, "Hostaway didn't return an access token.");
  return data.access_token;
}

type Listing = { id: number | string; name?: string; internalListingName?: string; externalListingName?: string; city?: string; address?: string; street?: string };

export async function syncHostaway() {
  if (!hostawayConfigured()) throw new HttpError(400, "Hostaway isn't connected yet. Add HOSTAWAY_ACCOUNT_ID and HOSTAWAY_API_KEY to the app's settings.");
  const token = await accessToken();
  const listings: Listing[] = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const res = await fetch(`${API}/listings?limit=100&offset=${offset}`, { headers: { Authorization: `Bearer ${token}`, "Cache-control": "no-cache" } });
    if (!res.ok) throw new HttpError(502, `Hostaway listings request failed (status ${res.status}).`);
    const data = (await res.json()) as { result?: Listing[] };
    const page = data.result ?? [];
    listings.push(...page);
    if (page.length < 100) break;
  }

  const s = await db();
  let added = 0, updated = 0;
  for (const l of listings) {
    const hostawayId = String(l.id);
    const name = (l.name || l.externalListingName || l.internalListingName || `Listing ${hostawayId}`).trim().slice(0, 120);
    const city = (l.city || "").trim().slice(0, 80);
    const address = (l.address || l.street || "").trim().slice(0, 200);
    const [existing] = await s<{ id: string }[]>`select id from properties where hostaway_id = ${hostawayId}`;
    if (existing) {
      await s`update properties set name = ${name}, city = ${city}, address = ${address} where id = ${existing.id}`;
      updated++;
    } else {
      let slug = slugify(name);
      const taken = await s`select 1 from properties where slug = ${slug}`;
      if (taken.length) slug = `${slug}-${hostawayId}`.slice(0, 70);
      await s`insert into properties (name, slug, city, address, hostaway_id) values (${name}, ${slug}, ${city}, ${address}, ${hostawayId})`;
      added++;
    }
  }
  return { total: listings.length, added, updated };
}
