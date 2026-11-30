import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { db } from "./db";
import { HttpError, ConfigError } from "./errors";
export { HttpError, ConfigError };

const COOKIE = "th_staff";

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new ConfigError("Setup isn't finished: SESSION_SECRET is missing or shorter than 32 characters. Add it in Vercel → Settings → Environment Variables, then redeploy.");
  return s;
}
const key = () => new TextEncoder().encode(secret());

export type Staff = { id: string; name: string; email: string; phone: string; is_admin: boolean };

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 11);
}
export async function checkPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export async function startSession(techId: string) {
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
  });
}

export async function endSession() {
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
      select id, name, email, phone, is_admin from technicians where id = ${payload.sub} and active`;
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function requireStaff(admin = false): Promise<Staff> {
  const me = await currentStaff();
  if (!me) throw new HttpError(401, "Sign in to the maintenance portal first.");
  if (admin && !me.is_admin) throw new HttpError(403, "Only an admin can do this.");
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

export function photoSig(photoId: string) {
  return createHmac("sha256", secret()).update("photo:" + photoId).digest("base64url").slice(0, 32);
}
export function photoUrl(photoId: string) {
  return `/api/photos/${photoId}?sig=${photoSig(photoId)}`;
}
