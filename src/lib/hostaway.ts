import { db } from "./db";
import { slugify } from "./http";
import { HttpError } from "./auth";

/**
 * Pulls listings from Hostaway into the properties list.
 * Needs HOSTAWAY_ACCOUNT_ID and HOSTAWAY_API_KEY (Hostaway: Settings → Hostaway API → Create).
 * Property notes written in the portal are never overwritten.
 */

const API = "https://api.hostaway.com/v1";

const ID_NAMES = ["HOSTAWAY_ACCOUNT_ID", "HOSTAWAY_ACCOUNTID", "HOSTAWAY_ACCOUNT", "HOSTAWAY_CLIENT_ID", "HOSTAWAY_ID"];
const KEY_NAMES = ["HOSTAWAY_API_KEY", "HOSTAWAY_APIKEY", "HOSTAWAY_API", "HOSTAWAY_KEY", "HOSTAWAY_API_SECRET", "HOSTAWAY_CLIENT_SECRET", "HOSTAWAY_SECRET"];
const first = (names: string[]) => names.map((n) => process.env[n]?.trim()).find((v) => !!v);

/** Hostaway credentials, accepting a few common spellings of the setting names. */
export function hostawayCreds() {
  return { accountId: first(ID_NAMES), apiKey: first(KEY_NAMES) };
}
export const hostawayConfigured = () => { const c = hostawayCreds(); return !!(c.accountId && c.apiKey); };

/** For admins: which Hostaway setting NAMES this deployment can see (never values), and what's missing. */
export function hostawayDiagnosis() {
  const c = hostawayCreds();
  return {
    found: Object.keys(process.env).filter((k) => /HOSTAWAY/i.test(k) && process.env[k]?.trim()).sort(),
    missing: [!c.accountId && "HOSTAWAY_ACCOUNT_ID", !c.apiKey && "HOSTAWAY_API_KEY"].filter(Boolean) as string[],
  };
}

async function accessToken(): Promise<string> {
  const res = await fetch(`${API}/accessTokens`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-control": "no-cache" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: hostawayCreds().accountId!,
      client_secret: hostawayCreds().apiKey!,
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
