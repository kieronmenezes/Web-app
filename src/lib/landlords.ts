import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { db } from "./db";
import { HttpError } from "./errors";
import { bad, str } from "./http";
import { channelDb } from "./channels";
import { cookieDomain } from "./domains";
import { getAccount } from "./billing";
import { twilio, twilioReady, portalUrl } from "./alerts";
import { e164, PHONE_HELP } from "./phone";
import { hostsOf, send } from "./notifications";
import { instalments } from "./instalments";

/**
 * Landlord Portal. A host who manages homes for landlords (the owners) can give each landlord their own sign-in.
 * A landlord sees only their own homes: who is staying, what each stay paid, and a monthly statement showing the
 * host's fee for every guest as a percentage. Landlords have their own login, separate from the host's team, so
 * they can never reach anything else.
 */

const SCHEMA = `
create table if not exists landlords (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  name text not null,
  email text not null default '',
  phone text not null default '',
  fee_percent numeric(5,2) not null default 20,
  currency text not null default 'GBP',
  password_hash text,
  invite_hash text,
  invite_expires timestamptz,
  active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists landlords_account_idx on landlords(account_id);
create unique index if not exists landlords_email_idx on landlords(account_id, lower(email)) where email <> '' and active;
create table if not exists landlord_statements (
  landlord_id uuid not null,
  month text not null,                 -- YYYY-MM
  data jsonb not null,
  sent_at timestamptz not null default now(),
  primary key (landlord_id, month)
);
alter table properties add column if not exists landlord_id uuid;
-- What else the host lets this landlord see in their portal (read-only, their own homes only).
alter table landlords add column if not exists see_cleaning boolean not null default false;
alter table landlords add column if not exists see_maintenance boolean not null default false;
-- Invite links don't expire. Once a link has been used to choose a password it keeps working, but as a sign-in page.
alter table landlords add column if not exists invite_used boolean not null default false;
alter table landlords add column if not exists password_changed_at timestamptz;
`;
// Amounts the host types in for a booking (iCal bookings don't include a price). Kept apart from the booking so a calendar sync never wipes them.
const TENANT_SCHEMA = `
create table if not exists booking_money (
  booking_id uuid primary key,
  total numeric(12,2),
  guest_name text,
  updated_at timestamptz not null default now()
);
`;

let ready: Promise<unknown> | null = null;
export async function ldb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}
type Sql = Awaited<ReturnType<typeof channelDb>>;
const tready = new WeakMap<object, Promise<void>>();
async function moneyDb(accountId: string): Promise<Sql> {
  const t = await channelDb(accountId);
  if (!tready.has(t)) tready.set(t, t.unsafe(TENANT_SCHEMA).then(() => undefined).catch((e) => { tready.delete(t); throw e; }));
  await tready.get(t);
  return t;
}

export type Landlord = { id: string; account_id: string; name: string; email: string; phone: string; fee_percent: number; currency: string; has_login: boolean; invited: boolean; last_login_at: Date | null; created_at: Date;
  see_cleaning: boolean; see_maintenance: boolean };
const LCOLS = (s: Sql) => s`id, account_id, name, email, phone, fee_percent::float as fee_percent, currency, see_cleaning, see_maintenance, password_hash is not null as has_login,
  (invite_hash is not null and not invite_used) as invited, last_login_at, created_at`;

/* ---------- landlord sign-in (its own cookie, never the team's) ---------- */

const COOKIE = "th_landlord";
const key = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new HttpError(500, "SESSION_SECRET is missing.");
  return new TextEncoder().encode(s);
};
export async function startLandlordSession(id: string, req?: Request) {
  // Landlords stay signed in for a year, and every visit pushes that out again (see refreshLandlordSession).
  const token = await new SignJWT({ sub: id, kind: "landlord" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("365d").sign(key());
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365, domain: cookieDomain(req) });
  const s = await ldb();
  await s`update landlords set last_login_at = now() where id = ${id}`;
}
/** Renews the sign-in (another year) when it's more than a day old, so a landlord who keeps visiting is never signed out. */
export async function refreshLandlordSession(id: string, req: Request) {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return;
  try {
    const { payload } = await jwtVerify(token, key());
    if (payload.sub === id && typeof payload.iat === "number" && Date.now() / 1000 - payload.iat > 86400) await startLandlordSession(id, req);
  } catch { /* leave it */ }
}
export async function endLandlordSession(req?: Request) {
  (await cookies()).set(COOKIE, "", { path: "/", maxAge: 0, domain: cookieDomain(req) });
  (await cookies()).delete(COOKIE);
}
export async function currentLandlord(): Promise<(Landlord & { host: string }) | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    if (payload.kind !== "landlord" || typeof payload.sub !== "string") return null;
    const s = await ldb();
    const [l] = await s<(Landlord & { host: string })[]>`select ${LCOLS(s)}, (select name from accounts a where a.id = l.account_id) as host
      from landlords l where id = ${payload.sub} and active and password_hash is not null
        and (password_changed_at is null or password_changed_at <= to_timestamp(${typeof payload.iat === "number" ? payload.iat + 1 : 0}))`;
    return l ?? null;
  } catch { return null; }
}
export async function requireLandlord() {
  const l = await currentLandlord();
  if (!l) throw new HttpError(401, "Please sign in.");
  return l;
}

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** A link the landlord opens to choose their password. It doesn't expire; making a new one (e.g. to reset a forgotten password) cancels the old one. */
export async function inviteLink(accountId: string, id: string) {
  const s = await ldb();
  const token = randomBytes(24).toString("base64url");
  const [l] = await s<{ name: string }[]>`update landlords set invite_hash = ${sha(token)}, invite_expires = null, invite_used = false
    where id = ${id} and account_id = ${accountId} and active returning name`;
  if (!l) bad("Landlord not found.", 404);
  const [{ subdomain }] = await s<{ subdomain: string | null }[]>`select subdomain from accounts where id = ${accountId}`;
  return portalUrl(`/landlord/welcome?t=${token}`, subdomain);
}
export async function landlordForInvite(token: string) {
  if (!/^[A-Za-z0-9_-]{20,60}$/.test(token)) return null;
  const s = await ldb();
  const [l] = await s<{ id: string; name: string; email: string; host: string; invite_hash: string; used: boolean }[]>`
    select l.id, l.name, l.email, a.name as host, l.invite_hash, (l.invite_used and l.password_hash is not null) as used from landlords l join accounts a on a.id = l.account_id
    where l.invite_hash = ${sha(token)} and l.active`;
  if (!l || !timingSafeEqual(Buffer.from(l.invite_hash), Buffer.from(sha(token)))) return null;
  return l;
}

/* ---------- host: managing landlords ---------- */

export async function listLandlords(accountId: string) {
  const s = await ldb();
  const rows = await s<Landlord[]>`select ${LCOLS(s)} from landlords where account_id = ${accountId} and active order by name`;
  const props = await s<{ id: string; name: string; landlord_id: string | null }[]>`select id, name, landlord_id from properties where account_id = ${accountId} order by name`;
  return { landlords: rows.map((l) => ({ ...l, properties: props.filter((p) => p.landlord_id === l.id).map((p) => p.id) })), properties: props.map((p) => ({ id: p.id, name: p.name, landlord_id: p.landlord_id })) };
}

function fields(b: Record<string, unknown>, cur?: Landlord) {
  const fee = b.fee_percent !== undefined ? Number(b.fee_percent) : cur?.fee_percent ?? 20;
  if (!Number.isFinite(fee) || fee < 0 || fee > 100) bad("Enter your fee as a percentage between 0 and 100.");
  const email = (b.email !== undefined ? str(b.email, 160, "Email", false) : cur?.email ?? "").toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad("That email doesn't look right.");
  const phone = (b.phone !== undefined ? str(b.phone, 30, "Mobile", false) : cur?.phone ?? "").replace(/[\s-]/g, "");
  if (phone && !e164(phone)) bad(PHONE_HELP);
  const currency = ["GBP", "EUR", "USD"].includes(b.currency as string) ? (b.currency as string) : cur?.currency ?? "GBP";
  const flag = (k: "see_cleaning" | "see_maintenance") => (typeof b[k] === "boolean" ? (b[k] as boolean) : cur?.[k] ?? false);
  return { name: b.name !== undefined ? str(b.name, 120, "Name") : cur!.name, email, phone, fee: Math.round(fee * 100) / 100, currency, cleaning: flag("see_cleaning"), maintenance: flag("see_maintenance") };
}

async function setProperties(accountId: string, id: string, ids: unknown) {
  if (!Array.isArray(ids)) return;
  const want = ids.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x));
  const s = await ldb();
  await s`update properties set landlord_id = null where account_id = ${accountId} and landlord_id = ${id} and not (id = any(${want}))`;
  if (want.length) await s`update properties set landlord_id = ${id} where account_id = ${accountId} and id = any(${want})`;
}

export async function createLandlord(accountId: string, b: Record<string, unknown>) {
  const f = fields(b);
  const s = await ldb();
  try {
    const [r] = await s<{ id: string }[]>`insert into landlords (account_id, name, email, phone, fee_percent, currency, see_cleaning, see_maintenance)
      values (${accountId}, ${f.name}, ${f.email}, ${f.phone}, ${f.fee}, ${f.currency}, ${f.cleaning}, ${f.maintenance}) returning id`;
    await setProperties(accountId, r.id, b.properties);
    return r.id;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") bad("You already have a landlord with that email.", 409);
    throw e;
  }
}

export async function getLandlord(accountId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Landlord not found.", 404);
  const s = await ldb();
  const [l] = await s<Landlord[]>`select ${LCOLS(s)} from landlords where id = ${id} and account_id = ${accountId} and active`;
  if (!l) bad("Landlord not found.", 404);
  return l;
}

export async function updateLandlord(accountId: string, id: string, b: Record<string, unknown>) {
  const cur = await getLandlord(accountId, id);
  const f = fields(b, cur);
  const s = await ldb();
  try {
    await s`update landlords set name = ${f.name}, email = ${f.email}, phone = ${f.phone}, fee_percent = ${f.fee}, currency = ${f.currency}, see_cleaning = ${f.cleaning}, see_maintenance = ${f.maintenance} where id = ${id}`;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") bad("You already have a landlord with that email.", 409);
    throw e;
  }
  await setProperties(accountId, id, b.properties);
}

/** Removes a landlord: their sign-in stops working and their homes are unlinked. Past statements are kept. */
export async function removeLandlord(accountId: string, id: string) {
  await getLandlord(accountId, id);
  const s = await ldb();
  await s`update landlords set active = false, invite_hash = null, password_hash = null where id = ${id}`;
  await s`update properties set landlord_id = null where landlord_id = ${id}`;
}

/** Texts the landlord their invite link (if they have a mobile and texts are set up). */
export async function textInvite(accountId: string, id: string) {
  const l = await getLandlord(accountId, id);
  const phone = e164(l.phone);
  if (!phone) bad("Add the landlord's mobile number first.");
  if (!twilioReady()) bad("Text messages aren't set up. Copy the link and send it yourself.", 503);
  const link = await inviteLink(accountId, id);
  const host = (await getAccount(accountId))?.name ?? "Your property manager";
  await twilio("Messages", { To: phone, Body: `${host} has set up your Landlord Portal. See who's staying at your home, what each stay paid, and your monthly statements:\n${link}` });
}

/* ---------- stays and money ---------- */

export type Stay = { id: string; property_id: string; property: string; channel: string; check_in: string; check_out: string; nights: number; guests: number | null;
  guest: string; amount: number | null; monthly: number | null; currency: string; kind: "booking" | "blocked"; edited: boolean };

const nightsOf = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Stays at a set of homes arriving between two dates, plus monthly-paid stays with a payment due then, with any amounts the host has typed in. */
async function staysAt(accountId: string, props: { id: string; name: string }[], from: string, to: string, currency: string): Promise<Stay[]> {
  if (!props.length) return [];
  const t = await moneyDb(accountId);
  const name = new Map(props.map((p) => [p.id, p.name]));
  const rows = await t<{ id: string; property_id: string; channel: string; check_in: string; check_out: string; kind: string; guest_name: string | null; guests: number | null;
    total: string | null; currency: string | null; monthly: string | null; m_total: string | null; m_guest: string | null; m_set: boolean }[]>`
    select b.id, b.property_id::text, b.channel, to_char(b.check_in, 'YYYY-MM-DD') as check_in, to_char(b.check_out, 'YYYY-MM-DD') as check_out, b.kind,
      b.guest_name, b.guests, b.total, b.currency, b.monthly, m.total as m_total, m.guest_name as m_guest, m.booking_id is not null as m_set
    from bookings b left join booking_money m on m.booking_id = b.id
    where b.property_id::text = any(${props.map((p) => p.id)}) and b.check_in < ${to}::date and (b.check_in >= ${from}::date or (b.monthly is not null and b.check_out > ${from}::date))
    order by b.check_in, b.property_id`;
  return rows.map((r) => {
    const raw = r.m_total ?? r.total;
    const guest = r.m_guest || (r.guest_name && !/^(reserved|not available|blocked|airbnb \(not available\))$/i.test(r.guest_name) ? r.guest_name : "");
    return {
      id: r.id, property_id: r.property_id, property: name.get(r.property_id) ?? "", channel: r.channel, check_in: r.check_in, check_out: r.check_out,
      nights: nightsOf(r.check_in, r.check_out), guests: r.guests, guest: r.kind === "blocked" ? "" : guest || "Guest",
      amount: raw === null ? null : Math.round(Number(raw) * 100), monthly: r.monthly === null ? null : Math.round(Number(r.monthly) * 100), currency: (r.currency || currency).toUpperCase(), kind: r.kind === "blocked" ? "blocked" : "booking", edited: r.m_set,
    };
  });
}

export async function homesOf(landlordId: string) {
  const s = await ldb();
  return s<{ id: string; name: string; city: string }[]>`select id::text, name, city from properties where landlord_id = ${landlordId} order by name`;
}

/** What a landlord sees on their home page: who's staying now, who's coming, and recent stays. */
export async function landlordStays(l: Landlord) {
  const homes = await homesOf(l.id);
  const today = ukToday();
  const stays = (await staysAt(l.account_id, homes, addDays(today, -120), addDays(today, 400), l.currency)).filter((x) => x.kind === "booking" && (x.check_in >= addDays(today, -120) || x.monthly !== null));
  return { homes, stays: stays.map((x) => ({ ...x, when: x.check_out <= today ? "past" : x.check_in <= today ? "now" : "upcoming" })) };
}

/** The host types in what a stay paid (and a guest name) when the booking site's calendar doesn't include them. */
export async function setBookingMoney(accountId: string, bookingId: string, b: { amount?: unknown; guest?: unknown }) {
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) bad("Booking not found.", 404);
  const t = await moneyDb(accountId);
  const s = await ldb();
  const [bk] = await t<{ property_id: string }[]>`select property_id::text from bookings where id = ${bookingId}`;
  const [p] = bk ? await s`select 1 from properties where id = ${bk.property_id} and account_id = ${accountId}` : [];
  if (!bk || !p) bad("Booking not found.", 404);
  let total: number | null = null;
  if (b.amount !== undefined && b.amount !== null && String(b.amount).trim() !== "") {
    total = Number(String(b.amount).replace(/[£$€,\s]/g, ""));
    if (!Number.isFinite(total) || total < 0 || total > 1_000_000) bad("Enter the amount as a number, like 450 or 450.50.");
    total = Math.round(total * 100) / 100;
  }
  const guest = b.guest !== undefined ? str(b.guest, 120, "Guest name", false) || null : null;
  await t`insert into booking_money (booking_id, total, guest_name) values (${bookingId}, ${total}, ${guest})
    on conflict (booking_id) do update set total = excluded.total, guest_name = coalesce(excluded.guest_name, booking_money.guest_name), updated_at = now()`;
}

/* ---------- monthly statements ---------- */

export type StatementLine = { id: string; property: string; guest: string; channel: string; check_in: string; check_out: string; nights: number; amount: number | null; fee: number | null; net: number | null;
  /** Set for a monthly-paid stay: which payment this is, the monthly rent and the whole stay's dates. */ part?: { n: number; of: number; monthly: number; stay_in: string; stay_out: string; partial: boolean } };

/**
 * What a set of stays paid in a period: a one-off stay counts in full in the month the guest arrives; a monthly-paid stay
 * counts each payment in the month it's due (check-in day, then the same day each month).
 */
function moneyLines(stays: Stay[], from: string, to: string, pct: number): StatementLine[] {
  const out: StatementLine[] = [];
  const fee = (a: number | null) => (a === null ? null : Math.round((a * pct) / 100));
  for (const x of stays) {
    if (x.kind !== "booking") continue;
    if (x.monthly === null) {
      if (x.check_in < from || x.check_in >= to) continue;
      const f = fee(x.amount);
      out.push({ id: x.id, property: x.property, guest: x.guest, channel: x.channel, check_in: x.check_in, check_out: x.check_out, nights: x.nights, amount: x.amount, fee: f, net: x.amount === null ? null : x.amount - f! });
      continue;
    }
    for (const p of instalments(x.check_in, x.check_out, x.monthly)) {
      if (p.due < from || p.due >= to) continue;
      const f = fee(p.amount)!;
      out.push({ id: `${x.id}:${p.n}`, property: x.property, guest: x.guest, channel: x.channel, check_in: p.from, check_out: p.to, nights: p.nights, amount: p.amount, fee: f, net: p.amount - f,
        part: { n: p.n, of: p.of, monthly: x.monthly, stay_in: x.check_in, stay_out: x.check_out, partial: p.partial } });
    }
  }
  return out.sort((a, b) => a.check_in.localeCompare(b.check_in));
}
export type Statement = {
  month: string; landlord: string; host: string; fee_percent: number; currency: string; homes: string[];
  lines: StatementLine[]; gross: number; fee: number; net: number; nights: number; missing: number; issued_at: string | null;
};

const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nextMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; };
export const prevMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };
export const thisMonth = () => ukToday().slice(0, 7);
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Works out a month's statement from the bookings: every stay arriving that month, what it paid, the host's fee and the landlord's share. */
export async function buildStatement(l: Landlord, month: string): Promise<Statement> {
  const homes = await homesOf(l.id);
  const host = (await getAccount(l.account_id))?.name ?? "";
  const stays = await staysAt(l.account_id, homes, `${month}-01`, `${nextMonth(month)}-01`, l.currency);
  const pct = Number(l.fee_percent);
  const lines = moneyLines(stays, `${month}-01`, `${nextMonth(month)}-01`, pct);
  const sum = (k: "amount" | "fee" | "net") => lines.reduce((n, x) => n + (x[k] ?? 0), 0);
  return { month, landlord: l.name, host, fee_percent: pct, currency: l.currency, homes: homes.map((h) => h.name), lines,
    gross: sum("amount"), fee: sum("fee"), net: sum("net"), nights: lines.reduce((n, x) => n + x.nights, 0), missing: lines.filter((x) => x.amount === null).length, issued_at: null };
}

export async function issuedStatements(landlordId: string) {
  const s = await ldb();
  return s<{ month: string; data: Statement; sent_at: Date }[]>`select month, data, sent_at from landlord_statements where landlord_id = ${landlordId} order by month desc`;
}
export async function issuedStatement(landlordId: string, month: string) {
  const s = await ldb();
  const [r] = await s<{ data: Statement; sent_at: Date }[]>`select data, sent_at from landlord_statements where landlord_id = ${landlordId} and month = ${month}`;
  return r ? { ...r.data, issued_at: r.sent_at.toISOString() } : null;
}

/** Saves the month's statement for the landlord to see (replacing an earlier one), and texts them. */
export async function issueStatement(l: Landlord, month: string, opts: { allowMissing?: boolean; text?: boolean } = {}) {
  if (!MONTH.test(month)) bad("Choose a month.");
  if (month >= thisMonth()) bad("A month's statement can be sent once the month is over.");
  const st = await buildStatement(l, month);
  if (st.missing && !opts.allowMissing) bad(`${st.missing} stay${st.missing === 1 ? " is" : "s are"} missing an amount. Add ${st.missing === 1 ? "it" : "them"} first.`, 409);
  const s = await ldb();
  const [prev] = await s`select 1 from landlord_statements where landlord_id = ${l.id} and month = ${month}`;
  await s`insert into landlord_statements (landlord_id, month, data) values (${l.id}, ${month}, ${s.json(st)})
    on conflict (landlord_id, month) do update set data = excluded.data, sent_at = now()`;
  const phone = e164(l.phone);
  if (opts.text !== false && phone && l.has_login && twilioReady()) {
    const [{ subdomain }] = await s<{ subdomain: string | null }[]>`select subdomain from accounts where id = ${l.account_id}`;
    const label = monthName(month);
    await twilio("Messages", { To: phone, Body: `${st.host}: your ${prev ? "updated " : ""}${label} statement is ready. Your share: ${fmt(st.net, st.currency)} from ${st.lines.length} stay${st.lines.length === 1 ? "" : "s"}.\n${portalUrl(`/landlord/statements/${month}`, subdomain)}` })
      .catch((e) => console.error("statement text failed", e));
  }
  return st;
}

export const monthName = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const fmt = (p: number, c: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: c }).format(p / 100);

/**
 * Runs from the half-hourly cron. Once a month is over, each landlord's statement for it is sent automatically,
 * as long as every stay has an amount. If some don't, the host is told once so they can fill them in and send it.
 */
export async function monthlyStatements(accountId: string) {
  const s = await ldb();
  const month = prevMonth(thisMonth());
  const due = await s<Landlord[]>`select ${LCOLS(s)} from landlords l where account_id = ${accountId} and active
    and created_at < ${`${nextMonth(month)}-01`}::date
    and exists (select 1 from properties p where p.landlord_id = l.id)
    and not exists (select 1 from landlord_statements x where x.landlord_id = l.id and x.month = ${month})`;
  for (const l of due) {
    try {
      const st = await buildStatement(l, month);
      if (!st.missing) { await issueStatement(l, month); continue; }
      await send(accountId, await hostsOf(accountId), {
        kind: "statement_due", title: `${l.name}'s ${monthName(month)} statement needs amounts`,
        body: `${st.missing} stay${st.missing === 1 ? " doesn't" : "s don't"} have a price yet (calendar links don't include them). Add them and send the statement.`,
        url: `/staff/landlords/${l.id}?month=${month}`, dedupe: `statement:${l.id}:${month}`,
      });
    } catch (e) { console.error("statement failed", l.id, e); }
  }
}

/* ---------- insights ---------- */

export type InsightMonth = { month: string; gross: number; fee: number; net: number; stays: number; nights: number; missing: number; final: boolean };

/**
 * A landlord's earnings by month for one calendar year: sent statements where there is one (what they were told),
 * otherwise worked out live from the bookings, the same way a statement is. Months after this one are left out.
 */
export async function landlordInsights(l: Landlord, year: number) {
  const homes = await homesOf(l.id);
  const cur = thisMonth();
  const sent = new Map((await issuedStatements(l.id)).map((x) => [x.month, x.data]));
  const stays = await staysAt(l.account_id, homes, `${year}-01-01`, `${year + 1}-01-01`, l.currency);
  const pct = Number(l.fee_percent);
  const months: InsightMonth[] = [];
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, "0")}`;
    if (month > cur) break;
    const st = sent.get(month);
    if (st) { months.push({ month, gross: st.gross, fee: st.fee, net: st.net, stays: st.lines.length, nights: st.nights, missing: st.missing, final: true }); continue; }
    const mine = moneyLines(stays, `${month}-01`, `${nextMonth(month)}-01`, pct);
    const gross = mine.reduce((n, x) => n + (x.amount ?? 0), 0), fee = mine.reduce((n, x) => n + (x.fee ?? 0), 0);
    months.push({ month, gross, fee, net: gross - fee, stays: mine.length, nights: mine.reduce((n, x) => n + x.nights, 0), missing: mine.filter((x) => x.amount === null).length, final: false });
  }
  // Years they can look back on: from their first stay (or when they joined) to now, at most 6.
  const t = await moneyDb(l.account_id);
  const [first] = homes.length ? await t<{ y: number | null }[]>`select extract(year from min(check_in))::int as y from bookings where property_id::text = any(${homes.map((h) => h.id)}) and kind = 'booking'` : [{ y: null }];
  const nowY = Number(cur.slice(0, 4));
  const startY = Math.max(nowY - 5, Math.min(first?.y ?? nowY, new Date(l.created_at).getUTCFullYear(), nowY));
  const years = Array.from({ length: nowY - startY + 1 }, (_, i) => nowY - i);
  const sum = (k: "gross" | "fee" | "net" | "stays" | "nights") => months.reduce((n, x) => n + x[k], 0);
  return { year, years, currency: l.currency, fee_percent: pct, current: cur, months,
    totals: { gross: sum("gross"), fee: sum("fee"), net: sum("net"), stays: sum("stays"), nights: sum("nights") } };
}
