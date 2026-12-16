import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { allowed, apiPortal, needs } from "./plan-gate";
import { PORTALS } from "./portals";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { db } from "./db";
import { HttpError, ConfigError } from "./errors";
import { getAccount, isUsable, syncAccount } from "./billing";
import { cookieDomain } from "./domains";
import { e164 } from "./phone";
import { MFA_MS, needsMfa } from "./mfa";
export { HttpError, ConfigError };

const COOKIE = "th_staff";

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new ConfigError("Setup isn't finished: SESSION_SECRET is missing or shorter than 32 characters. Add it in Vercel → Settings → Environment Variables, then redeploy.");
  return s;
}
const key = () => new TextEncoder().encode(secret());

export type Staff = { id: string; name: string; email: string; phone: string; is_admin: boolean; is_cleaner: boolean; cleaning_only: boolean; maintenance_only: boolean; own_jobs_only: boolean; account_id: string; account_name: string; is_owner: boolean;
  /** For a cleaner who works for several hosts: their login at each host (this one included). */
  links?: string[] };

/**
 * How someone proved who they are when they signed in. A cleaner who works for several hosts has one cleaning-only
 * login per host; one sign-in opens all of them, but only the ones the proof covers:
 *  - a texted code proves the mobile number, so every cleaning login with that number;
 *  - a password proves the logins it was checked against, plus ones later added for the same email that share that password.
 */
export type Proof = { via: "phone"; phone: string } | { via: "password"; email: string; ids: string[]; fps: string[] };

/** A fingerprint of a stored password hash, so a sign-in only stretches to logins that had that same password when it happened. */
export const hashPrint = (hash: string) => createHash("sha256").update(hash).digest("hex");

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 11);
}
export async function checkPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

/** `mfa`: when this sign-in last passed an email code (hosts need one every 7 days). */
export async function startSession(techId: string, req?: Request, proof?: Proof, mfa?: number) {
  const token = await new SignJWT({ sub: techId, ...(proof ? { proof } : {}), ...(mfa ? { mfa } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(key());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    domain: cookieDomain(req),
  });
}

export async function endSession(req?: Request) {
  (await cookies()).set(COOKIE, "", { path: "/", maxAge: 0, domain: cookieDomain(req) });
  (await cookies()).delete(COOKIE);
}

/** The signed-in team member, or null. */
export async function currentStaff(): Promise<Staff | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    if (typeof payload.sub !== "string") return null;
    const s = await db();
    const iat = typeof payload.iat === "number" ? payload.iat : 0;
    const rows = await s<Staff[]>`
      select t.id, t.name, t.email, t.phone, t.is_admin, t.is_cleaner, t.cleaning_only, t.maintenance_only, t.own_jobs_only, t.account_id, a.name as account_name, a.is_owner
      from technicians t join accounts a on a.id = t.account_id where t.id = ${payload.sub} and t.active
        and (t.password_changed_at is null or t.password_changed_at <= to_timestamp(${iat + 1}))`;
    const me = rows[0] ?? null;
    // Hosts confirm a code from their email once a week; after 7 days they're signed out until they do.
    if (me && needsMfa(me)) {
      const at = Number(payload.mfa);
      if (!Number.isFinite(at) || Date.now() - at > MFA_MS) return null;
    }
    if ((me?.cleaning_only || me?.maintenance_only) && payload.proof) {
      const links = await linkedLogins(payload.proof as Proof, me.maintenance_only ? "maintenance" : "cleaning");
      if (links.includes(me.id) && links.length > 1) me.links = links;
    }
    return me;
  } catch {
    return null;
  }
}

/**
 * Every active login of the same kind the sign-in proof covers, most recently used first: cleaning-only logins for a cleaner,
 * maintenance-only logins for a maintenance company.
 */
export async function linkedLogins(proof: Proof, kind: "cleaning" | "maintenance" = "cleaning"): Promise<string[]> {
  const s = await db();
  const sameKind = kind === "maintenance" ? s`maintenance_only` : s`cleaning_only`;
  if (proof?.via === "phone" && typeof proof.phone === "string") {
    const tail = proof.phone.replace(/\D/g, "").slice(-9);
    const rows = await s<{ id: string; phone: string }[]>`select id, phone from technicians
      where active and ${sameKind} and phone <> '' and regexp_replace(phone, '[^0-9]', '', 'g') like ${"%" + tail} order by last_login_at desc nulls last`;
    return rows.filter((r) => e164(r.phone) === proof.phone).map((r) => r.id);
  }
  if (proof?.via === "password" && typeof proof.email === "string" && Array.isArray(proof.ids) && proof.ids.length) {
    // The logins the password was checked against, plus ones a host added later for this email with that exact password.
    // Bound to the password as it was at sign-in: if it changes, an older sign-in doesn't stretch to new logins.
    const fps = Array.isArray(proof.fps) ? proof.fps : [];
    const rows = await s<{ id: string; password_hash: string }[]>`select id, password_hash from technicians
      where active and ${sameKind} and lower(email) = ${proof.email} order by last_login_at desc nulls last`;
    return rows.filter((r) => proof.ids.includes(r.id) || fps.includes(hashPrint(r.password_hash))).map((r) => r.id);
  }
  return [];
}

/** Moves a cleaner who works for several hosts to their login at another host, keeping the same sign-in. */
export async function switchLogin(me: Staff, to: string, req?: Request) {
  if (!me.links?.includes(to)) throw new HttpError(404, "That host isn't one of yours.");
  const token = (await cookies()).get(COOKIE)?.value;
  const { payload } = await jwtVerify(token!, key());
  await startSession(to, req, payload.proof as Proof, typeof payload.mfa === "number" ? payload.mfa : undefined);
  const s = await db();
  await s`update technicians set last_login_at = now() where id = ${to}`;
}

/**
 * The signed-in team member. Routes the Cleaning Portal uses pass `cleaning: true` so cleaning-only logins can use them. Unless `allowInactive`, also requires the host's subscription (or free trial)
 * to be running, so an expired account can only reach its billing page.
 */
/** `maintenance: true` marks routes Maintenance (and its shared pieces: notifications, account) uses, so maintenance-only logins can reach them. */
export async function requireStaff(admin = false, opts: { allowInactive?: boolean; cleaning?: boolean; maintenance?: boolean } = {}): Promise<Staff> {
  const me = await currentStaff();
  if (!me) throw new HttpError(401, "Please sign in to TrustiHost first.");
  // Cleaning-only logins (e.g. a cleaning company) can reach the Cleaning Portal and nothing else.
  if (me.cleaning_only && !opts.cleaning) throw new HttpError(403, "This login can only use the Cleaning Portal.");
  // Maintenance-only logins (a handyman or maintenance company) can reach Maintenance and nothing else.
  if (me.maintenance_only && !opts.maintenance) throw new HttpError(403, "This login can only use Maintenance.");
  if (admin && !me.is_admin) throw new HttpError(403, "Only an admin can do this.");
  if (!opts.allowInactive && !me.is_owner) {
    const a = await getAccount(me.account_id);
    if (!a || !isUsable(await syncAccount(a))) throw new HttpError(402, "Your TrustiHost subscription isn't active. An admin can restart it on the Billing page.");
    // Only the features in the host's package (Starter, Pro, Complete).
    const k = me.cleaning_only || me.maintenance_only ? null : apiPortal((await headers()).get("x-th-path") ?? "");
    if (k && !allowed(a.plan_tier, k)) throw new HttpError(403, `${PORTALS.find((p) => p.key === k)?.name ?? "This feature"} is included in the ${needs(k)} package. An admin can upgrade on the Billing page.`);
  }
  return me;
}

/** Only the TrustiHost owner's admins (for the owner dashboard). */
export async function requireOwner(): Promise<Staff> {
  const me = await requireStaff(true);
  if (!me.is_owner) throw new HttpError(404, "Not found.");
  return me;
}

/* ---------- guest access tokens ---------- */

export function newGuestToken() {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: sha256(token) };
}
export function sha256(v: string) {
  return createHash("sha256").update(v).digest("hex");
}
export function sameHash(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/* ---------- signed photo links ---------- */

/** Photo links name the account (whose database holds the photo) and are signed so they can't be guessed or altered. */
export function photoSig(photoId: string, accountId: string) {
  return createHmac("sha256", secret()).update(`photo:${accountId}:${photoId}`).digest("base64url").slice(0, 32);
}
export function photoUrl(photoId: string, accountId: string) {
  return `/api/photos/${photoId}?a=${accountId}&sig=${photoSig(photoId, accountId)}`;
}
