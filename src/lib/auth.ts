import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { db } from "./db";
import { HttpError, ConfigError } from "./errors";
import { getAccount, isUsable, syncAccount } from "./billing";
import { cookieDomain } from "./domains";
export { HttpError, ConfigError };

const COOKIE = "th_staff";

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new ConfigError("Setup isn't finished: SESSION_SECRET is missing or shorter than 32 characters. Add it in Vercel → Settings → Environment Variables, then redeploy.");
  return s;
}
const key = () => new TextEncoder().encode(secret());

export type Staff = { id: string; name: string; email: string; phone: string; is_admin: boolean; is_cleaner: boolean; cleaning_only: boolean; account_id: string; account_name: string; is_owner: boolean };

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 11);
}
export async function checkPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export async function startSession(techId: string, req?: Request) {
  const token = await new SignJWT({ sub: techId })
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
    const rows = await s<Staff[]>`
      select t.id, t.name, t.email, t.phone, t.is_admin, t.is_cleaner, t.cleaning_only, t.account_id, a.name as account_name, a.is_owner
      from technicians t join accounts a on a.id = t.account_id where t.id = ${payload.sub} and t.active`;
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * The signed-in team member. Routes the Cleaning Portal uses pass `cleaning: true` so cleaning-only logins can use them. Unless `allowInactive`, also requires the host's subscription (or free trial)
 * to be running, so an expired account can only reach its billing page.
 */
export async function requireStaff(admin = false, opts: { allowInactive?: boolean; cleaning?: boolean } = {}): Promise<Staff> {
  const me = await currentStaff();
  if (!me) throw new HttpError(401, "Sign in to the maintenance portal first.");
  // Cleaning-only logins (e.g. a cleaning company) can reach the Cleaning Portal and nothing else.
  if (me.cleaning_only && !opts.cleaning) throw new HttpError(403, "This login can only use the Cleaning Portal.");
  if (admin && !me.is_admin) throw new HttpError(403, "Only an admin can do this.");
  if (!opts.allowInactive && !me.is_owner) {
    const a = await getAccount(me.account_id);
    if (!a || !isUsable(await syncAccount(a))) throw new HttpError(402, "Your TrustiHost subscription isn't active. An admin can restart it on the Billing page.");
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
