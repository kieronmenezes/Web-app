import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { db } from "./db";
import { HttpError } from "./errors";
import { hashPassword } from "./auth";
import { emailReady, sendEmail } from "./email";
import { ldb } from "./landlords";
import { mainOrigin, siteOrigin } from "./domains";

/**
 * "Forgot password" for everyone who signs in with an email: hosts and their team, cleaners, maintenance and landlords.
 * We email a one-time link (valid 1 hour). Opening it lets them choose a new password, which replaces the old one on
 * every login they have under that email (at this host only, when they're on a host's own address), and signs out
 * anyone still signed in with the old password.
 */

export type Who = "staff" | "landlord";
export const RESET_MINUTES = 60;

const SCHEMA = `
create table if not exists password_resets (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  email text not null,
  account_id uuid,
  token_hash text not null,
  used boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists password_resets_email_idx on password_resets(lower(email), created_at);
`;
let ready: Promise<unknown> | null = null;
async function rdb() {
  await ldb(); // makes sure the landlords table and its columns exist
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

const secret = () => process.env.SESSION_SECRET ?? "";
const hashToken = (t: string) => createHmac("sha256", secret()).update(`pw-reset:${t}`).digest("hex");
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export const resetReady = () => emailReady();

/** The logins a reset for this email would change. */
async function loginsFor(kind: Who, email: string, accountId: string | null) {
  const s = await rdb();
  if (kind === "landlord")
    return s<{ id: string; name: string }[]>`select id, name from landlords where lower(email) = ${email} and active
      ${accountId ? s`and account_id = ${accountId}` : s``} order by last_login_at desc nulls last limit 20`;
  return s<{ id: string; name: string }[]>`select id, name from technicians where lower(email) = ${email} and active
    ${accountId ? s`and account_id = ${accountId}` : s``} order by last_login_at desc nulls last limit 20`;
}

/** Emails a reset link if there's a login for this email. Says nothing about whether there is one. */
export async function requestReset(kind: Who, rawEmail: string, here: { id: string; subdomain: string | null } | null, fallbackOrigin: string) {
  if (!resetReady()) throw new HttpError(503, "Password reset by email isn't switched on yet. Ask your host to set a new password for you.");
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Enter the email address you sign in with.");
  const s = await rdb();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from password_resets where lower(email) = ${email} and created_at > now() - interval '15 minutes'`;
  if (n >= 3) return; // quietly stop repeated requests; the earlier emails still work
  const logins = await loginsFor(kind, email, here?.id ?? null);
  if (!logins.length) return;
  const token = randomBytes(32).toString("base64url");
  await s`insert into password_resets (kind, email, account_id, token_hash, expires_at)
    values (${kind}, ${email}, ${here?.id ?? null}, ${hashToken(token)}, now() + ${`${RESET_MINUTES} minutes`}::interval)`;
  // The link only ever points at our own addresses, never at whatever address the request claimed to come from.
  const origin = (here ? siteOrigin(here.subdomain) : mainOrigin()) || fallbackOrigin;
  const link = `${origin}/reset-password?t=${token}${kind === "landlord" ? "&for=landlord" : ""}`;
  const first = logins[0].name?.split(" ")[0];
  const hello = first ? `Hi ${first},` : "Hi,";
  const where = kind === "landlord" ? "your Landlord Portal" : "TrustiHost";
  const text = `${hello}\n\nSomeone (hopefully you) asked to reset the password for ${where}.\n\nChoose a new password here:\n${link}\n\nThis link works once and expires in ${RESET_MINUTES} minutes. If you didn't ask for this, you can ignore this email: your password stays the same.\n\nTrustiHost`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#181425">
<p style="font-size:20px;font-weight:700;color:#1c1533;margin:0 0 16px">TrustiHost</p>
<p>${esc(hello)}</p><p>Someone (hopefully you) asked to reset the password for ${esc(where)}.</p>
<p style="margin:24px 0"><a href="${esc(link)}" style="background:#483283;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:12px;display:inline-block">Choose a new password</a></p>
<p style="color:#5b6b61;font-size:14px">This link works once and expires in ${RESET_MINUTES} minutes. If you didn't ask for this, you can ignore this email: your password stays the same.</p>
<p style="color:#5b6b61;font-size:12px;word-break:break-all">${esc(link)}</p></div>`;
  try { await sendEmail(email, kind === "landlord" ? "Reset your Landlord Portal password" : "Reset your TrustiHost password", text, html); }
  catch (e) { await s`delete from password_resets where token_hash = ${hashToken(token)}`; throw new HttpError(502, (e as Error).message); }
}

async function findReset(token: string) {
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) throw new HttpError(400, "This reset link isn't complete. Open it from the email again.");
  const s = await rdb();
  const [r] = await s<{ id: string; kind: Who; email: string; account_id: string | null; token_hash: string; used: boolean; live: boolean }[]>`
    select id, kind, email, account_id, token_hash, used, expires_at > now() as live from password_resets where token_hash = ${hashToken(token)}`;
  if (!r || !same(r.token_hash, hashToken(token))) throw new HttpError(400, "This reset link isn't valid. Ask for a new one from the sign-in page.");
  if (r.used) throw new HttpError(400, "This reset link has already been used. Ask for a new one if you need to.");
  if (!r.live) throw new HttpError(400, "This reset link has expired. Ask for a new one from the sign-in page.");
  return r;
}

/** Checks a link before the form is shown. */
export async function checkReset(token: string) {
  const r = await findReset(token);
  const at = r.email.indexOf("@");
  return { kind: r.kind, email: `${r.email[0]}•••${r.email.slice(at)}` };
}

/** Sets the new password on every login the link covers, uses up the link, and signs out old sessions. */
export async function finishReset(token: string, password: string) {
  if (password.length < 10) throw new HttpError(400, "Use a password of at least 10 characters.");
  if (password.length > 200) throw new HttpError(400, "That password is too long.");
  const r = await findReset(token);
  const s = await rdb();
  const [claimed] = await s`update password_resets set used = true where id = ${r.id} and not used returning id`;
  if (!claimed) throw new HttpError(400, "This reset link has already been used. Ask for a new one if you need to.");
  const hash = await hashPassword(password);
  const ids = (await loginsFor(r.kind, r.email, r.account_id)).map((l) => l.id);
  if (!ids.length) throw new HttpError(400, "We couldn't find that sign-in any more. Ask your host for help.");
  if (r.kind === "landlord")
    await s`update landlords set password_hash = ${hash}, invite_used = true, password_changed_at = now() where id = any(${ids}::uuid[])`;
  else // Opening the emailed link also proves the email address.
    await s`update technicians set password_hash = ${hash}, password_changed_at = now(), email_verified_at = coalesce(email_verified_at, now()) where id = any(${ids}::uuid[])`;
  // Any other links for this email stop working too.
  await s`update password_resets set used = true where lower(email) = ${r.email} and kind = ${r.kind} and not used`;
  return { kind: r.kind };
}

/**
 * For the TrustiHost owner only: a one-time reset link for a customer's login (their admin email), valid 24 hours.
 * Emailed to them if email is on, and handed back so it can be sent another way (WhatsApp, text).
 * Passwords are stored scrambled, so nobody, not even the owner, can read the old one: the customer picks a new one.
 */
export async function ownerResetLink(accountId: string, fallbackOrigin: string) {
  const s = await rdb();
  const [t] = await s<{ email: string; name: string | null }[]>`select lower(email) as email, name from technicians where account_id = ${accountId} and is_admin and active and email is not null order by created_at limit 1`;
  if (!t) throw new HttpError(404, "This customer has no admin login with an email.");
  const token = randomBytes(32).toString("base64url");
  await s`insert into password_resets (kind, email, account_id, token_hash, expires_at) values ('staff', ${t.email}, ${accountId}, ${hashToken(token)}, now() + interval '24 hours')`;
  const link = `${mainOrigin() || fallbackOrigin}/reset-password?t=${token}`;
  let emailed = false;
  if (emailReady()) {
    const first = t.name?.split(" ")[0];
    const text = `${first ? `Hi ${first},` : "Hi,"}\n\nHere's a link to choose a new password for TrustiHost:\n${link}\n\nIt works once and expires in 24 hours. Your email stays the same: ${t.email}\n\nTrustiHost`;
    try { await sendEmail(t.email, "Choose a new TrustiHost password", text); emailed = true; } catch (e) { console.warn("owner reset email", (e as Error).message); }
  }
  return { email: t.email, link, emailed };
}
