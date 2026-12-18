import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { resolveMx } from "dns/promises";
import { db } from "./db";
import { HttpError } from "./errors";
import { cookieDomain } from "./domains";
import { codeEmail, emailReady, sendEmail } from "./email";

/**
 * Email codes for hosts' sign-in. The first sign-in after signing up confirms the email address; after that we ask for a
 * fresh code once every 7 days. Between codes, the browser is remembered. Cleaners and maintenance logins are left out
 * (they sign in with texted codes). Switched off until email is set up, so nobody gets locked out.
 */

export const MFA_DAYS = 7;
export const MFA_MS = MFA_DAYS * 86400_000;
export const mfaOn = () => emailReady();
const TRUST = "th_mfa";

const SCHEMA = `
create table if not exists email_codes (
  id uuid primary key default gen_random_uuid(),
  tech_id uuid not null,
  code_hash text not null,
  attempts int not null default 0,
  used boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists email_codes_tech_idx on email_codes(tech_id, created_at);
alter table technicians add column if not exists email_verified_at timestamptz;
`;
let ready: Promise<unknown> | null = null;
async function mfaDb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

const secret = () => process.env.SESSION_SECRET ?? "";
const key = () => new TextEncoder().encode(secret());
const mac = (v: string) => createHmac("sha256", secret()).update(v).digest("base64url");
const codeHash = (id: string, code: string) => mac(`email-code:${id}:${code}`);
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** Hides most of an email: k•••@gmail.com */
export const maskEmail = (e: string) => e.replace(/^(.)[^@]*(@.*)$/, (_m, a, b) => `${a}•••${b}`);

/** Does this login need an email code? Only host logins (not cleaners or maintenance), and only once email is set up. */
export const needsMfa = (t: { cleaning_only: boolean; maintenance_only: boolean }) => mfaOn() && !t.cleaning_only && !t.maintenance_only;

/** Apple's App Store reviewers sign in with this demo login and can't receive our emailed codes, so it skips them.
 * (Its password still has to be right.) Override the list with MFA_SKIP_EMAILS, comma-separated. */
export const skipsMfa = (email: string) =>
  (process.env.MFA_SKIP_EMAILS ?? "appreview@trustihost.com,testy@gmail.com,mokhira00@gmail.com").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());

/** Emails a new code and returns a ticket the browser sends back with it. */
export async function sendCode(techId: string): Promise<{ ticket: string; to: string }> {
  const s = await mfaDb();
  const [t] = await s<{ name: string; email: string; email_verified_at: Date | null }[]>`select name, email, email_verified_at from technicians where id = ${techId}`;
  if (!t) throw new HttpError(404, "Account not found.");
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from email_codes where tech_id = ${techId} and created_at > now() - interval '15 minutes'`;
  if (n >= 4) throw new HttpError(429, "We've sent a few codes already. Check your inbox (and spam), or wait 15 minutes and try again.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const [row] = await s<{ id: string }[]>`insert into email_codes (tech_id, code_hash, expires_at) values (${techId}, 'pending', now() + interval '10 minutes') returning id`;
  await s`update email_codes set code_hash = ${codeHash(row.id, code)} where id = ${row.id}`;
  const m = codeEmail(t.name, code, !t.email_verified_at);
  try { await sendEmail(t.email, m.subject, m.text, m.html); }
  catch (e) { await s`delete from email_codes where id = ${row.id}`; throw new HttpError(502, (e as Error).message); }
  return { ticket: `${row.id}.${mac(`ticket:${row.id}:${techId}`).slice(0, 32)}`, to: maskEmail(t.email) };
}

function readTicket(ticket: unknown) {
  const [id, sig] = String(ticket ?? "").split(".");
  if (!id || !sig || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "Please sign in again.");
  return { id, sig };
}

/** Checks the code against the ticket. Returns the login it's for. */
export async function checkCode(ticket: unknown, code: string): Promise<string> {
  const { id, sig } = readTicket(ticket);
  const s = await mfaDb();
  const [c] = await s<{ tech_id: string; code_hash: string; attempts: number; used: boolean; live: boolean }[]>`
    select tech_id, code_hash, attempts, used, expires_at > now() as live from email_codes where id = ${id}`;
  if (!c || !same(sig, mac(`ticket:${id}:${c.tech_id}`).slice(0, 32))) throw new HttpError(400, "Please sign in again.");
  if (c.used) throw new HttpError(401, "That code has already been used. Sign in again.");
  if (!c.live) throw new HttpError(401, "That code has expired. Tap “Send a new code”.");
  if (c.attempts >= 5) throw new HttpError(429, "Too many wrong tries. Tap “Send a new code”.");
  if (!same(codeHash(id, code), c.code_hash)) {
    await s`update email_codes set attempts = attempts + 1 where id = ${id}`;
    throw new HttpError(401, "That code isn't right. Check the email and try again.");
  }
  const [ok] = await s<{ id: string }[]>`update email_codes set used = true where id = ${id} and not used returning id`;
  if (!ok) throw new HttpError(401, "That code has already been used. Sign in again.");
  await s`update technicians set email_verified_at = coalesce(email_verified_at, now()) where id = ${c.tech_id}`;
  await s`delete from email_codes where created_at < now() - interval '2 days'`;
  return c.tech_id;
}

/** Sends a new code for the same sign-in. */
export async function resendCode(ticket: unknown) {
  const { id, sig } = readTicket(ticket);
  const s = await mfaDb();
  const [c] = await s<{ tech_id: string; recent: boolean }[]>`select tech_id, created_at > now() - interval '30 minutes' as recent from email_codes where id = ${id}`;
  if (!c || !same(sig, mac(`ticket:${id}:${c.tech_id}`).slice(0, 32))) throw new HttpError(400, "Please sign in again.");
  if (!c.recent) throw new HttpError(400, "Please sign in again.");
  await s`update email_codes set used = true where id = ${id}`;
  return sendCode(c.tech_id);
}

/* ---------- remembering this browser for the week ---------- */

/** After a code, this browser is trusted until the week is up (tied to the password, so changing it ends the trust). */
export async function trustBrowser(techId: string, pf: string, at: number, req?: Request) {
  const token = await new SignJWT({ sub: techId, at, pf }).setProtectedHeader({ alg: "HS256" }).setExpirationTime(Math.floor((at + MFA_MS) / 1000)).sign(key());
  (await cookies()).set(TRUST, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: Math.floor(MFA_MS / 1000), domain: cookieDomain(req) });
}

/** When this browser last passed a code for this login, if it's still within the week. */
export async function trustedAt(techId: string, pf: string): Promise<number | null> {
  const token = (await cookies()).get(TRUST)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    const at = Number(payload.at);
    return payload.sub === techId && payload.pf === pf && Number.isFinite(at) && Date.now() - at < MFA_MS ? at : null;
  } catch { return null; }
}

/* ---------- checking an email is real at sign-up ---------- */

const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<"timeout">((r) => setTimeout(() => r("timeout"), ms))]);
async function mxOf(domain: string): Promise<"yes" | "no" | "unknown"> {
  try {
    const mx = await withTimeout(resolveMx(domain), 4000);
    return mx === "timeout" ? "unknown" : mx.some((m) => m.exchange && m.exchange !== ".") ? "yes" : "no";
  } catch (e) {
    const code = (e as { code?: string }).code;
    return code === "ENOTFOUND" || code === "ENODATA" ? "no" : "unknown";
  }
}

/**
 * True unless the email's domain clearly can't receive mail (it doesn't exist, or has no mail servers).
 * If our own DNS isn't working (a well-known domain doesn't resolve either), we don't block sign-up.
 */
export async function domainTakesMail(email: string): Promise<boolean> {
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return false;
  const r = await mxOf(domain);
  if (r !== "no") return true;
  return (await mxOf("gmail.com")) !== "yes" ? true : false;
}
