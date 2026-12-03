import { db } from "./db";
import { slugify } from "./http";
import { HttpError } from "./auth";
import { decrypt } from "./crypto";
import { getAccount, syncQuantity, type Account } from "./billing";

/**
 * Pulls listings from Hostaway into the properties list.
 * Needs HOSTAWAY_ACCOUNT_ID and HOSTAWAY_API_KEY (Hostaway: Settings → Hostaway API → Create).
 * Property notes written in the portal are never overwritten.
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

type Listing = { id: number | string; name?: string; internalListingName?: string; externalListingName?: string; city?: string; address?: string; street?: string };

export async function syncHostaway(accountId: string) {
  const a = await getAccount(accountId);
  if (!hostawayConfigured(a)) throw new HttpError(400, "Hostaway isn't connected yet. Enter your Hostaway Account ID and API key first.");
  const token = await accessToken(hostawayCreds(a));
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
    const [existing] = await s<{ id: string }[]>`select id from properties where account_id = ${accountId} and hostaway_id = ${hostawayId}`;
    if (existing) {
      await s`update properties set name = ${name}, city = ${city}, address = ${address} where id = ${existing.id}`;
      updated++;
    } else {
      let slug = slugify(name);
      const taken = await s`select 1 from properties where slug = ${slug}`;
      if (taken.length) slug = `${slug}-${hostawayId}`.slice(0, 70);
      await s`insert into properties (account_id, name, slug, city, address, hostaway_id) values (${accountId}, ${name}, ${slug}, ${city}, ${address}, ${hostawayId})`;
      added++;
    }
  }
  await syncQuantity(accountId);
  return { total: listings.length, added, updated };
}
