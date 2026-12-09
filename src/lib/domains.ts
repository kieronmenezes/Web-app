import { db } from "./db";

/**
 * Each host can have their own web address: <subdomain>.<ROOT_DOMAIN>, e.g. harbourstays.trustihost.co.uk.
 * Needs ROOT_DOMAIN set and a wildcard domain (*.ROOT_DOMAIN) added to the Vercel project.
 * Without it, everyone uses the main address and the subdomain is kept ready for later.
 */

export const RESERVED = new Set(["www", "app", "api", "admin", "staff", "owner", "hosts", "signup", "mail", "email", "help", "support", "billing", "status", "trustihost", "portal", "dashboard", "static", "assets", "cdn", "blog", "docs", "test", "dev", "staging"]);

export function rootDomain(): string | null {
  const r = (process.env.ROOT_DOMAIN || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^\./, "");
  return r || null;
}

/** The main site address (no host subdomain). */
export function mainOrigin(): string {
  const env = process.env;
  const base = env.APP_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return base.replace(/\/$/, "");
}

/** A host's own address when web addresses are switched on, otherwise the main site. */
export function siteOrigin(subdomain: string | null | undefined): string {
  const root = rootDomain();
  return subdomain && root ? `https://${subdomain}.${root}` : mainOrigin();
}

/** Where guest pages (/p/…, /b/…) live for a host: their own address if switched on, otherwise the main site. Same address the QR codes use. */
export function guestOrigin(subdomain: string | null | undefined, req?: Request): string {
  if (rootDomain() && subdomain) return siteOrigin(subdomain);
  return (process.env.APP_URL || (req ? new URL(req.url).origin : "") || mainOrigin()).replace(/\/$/, "");
}

export function requestHost(req: Request): string {
  return (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
}

/** The subdomain part of a request's address, if it's a host's own address. */
export function subdomainOf(host: string): string | null {
  const root = rootDomain();
  if (!root || !host.endsWith("." + root)) return null;
  const sub = host.slice(0, -(root.length + 1));
  return sub && !sub.includes(".") && !RESERVED.has(sub) ? sub : null;
}

/** The host account whose own address this request came in on, or null on the main site. */
export async function accountForRequest(req: Request): Promise<{ id: string; name: string } | null> {
  const sub = subdomainOf(requestHost(req));
  if (!sub) return null;
  const s = await db();
  const [a] = await s<{ id: string; name: string }[]>`select id, name from accounts where subdomain = ${sub}`;
  return a ?? null;
}

/** Checks a chosen subdomain: 3–30 letters, numbers or hyphens, not reserved, not taken. Returns an error message or null. */
export async function subdomainProblem(sub: string, exceptAccountId?: string): Promise<string | null> {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/.test(sub)) return "Use 3–30 lowercase letters, numbers or hyphens (not at the start or end).";
  if (RESERVED.has(sub)) return "That address is reserved. Try another.";
  const s = await db();
  const [taken] = await s`select id from accounts where subdomain = ${sub} and id <> ${exceptAccountId ?? "00000000-0000-0000-0000-000000000000"}`;
  return taken ? "That address is already taken. Try another." : null;
}

/** Suggests a free subdomain from a business name. */
export async function suggestSubdomain(name: string): Promise<string> {
  const base = (name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "").slice(0, 24)) || "host";
  let candidate = base.length >= 3 ? base : base + "stays";
  for (let n = 2; (await subdomainProblem(candidate)) && n < 500; n++) candidate = `${base.slice(0, 26)}${n}`;
  return candidate;
}

/** Session cookies work across the main site and hosts' own addresses. */
export function cookieDomain(req?: Request): string | undefined {
  const root = rootDomain();
  if (!root || !req) return undefined;
  const host = requestHost(req);
  return host === root || host.endsWith("." + root) ? "." + root : undefined;
}
