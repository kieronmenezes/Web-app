import { createHmac, createPrivateKey, randomBytes, sign as rsaSign, timingSafeEqual } from "crypto";
import { encrypt, decrypt } from "./crypto";
import { HttpError } from "./errors";
import { mainOrigin } from "./domains";
import { billsDb, dueIn } from "./bills";
import { hostsOf, send } from "./notifications";
import { aiConfigured, matchRentPayments } from "./ai";
import { EnduteError, enduteAccounts, enduteReady, enduteTransactions, type EnduteTx } from "./endute";

/**
 * Open Banking through Enable Banking (read-only account information). The host links the bank account that pays
 * their bills; every few hours we read its recent payments. Only payments that match one of their bills are kept:
 * a match marks the bill paid (green), a payment the bank declined or sent back marks it declined (orange), and a bill
 * past its due date with no payment stays not paid (red).
 *
 * Set ENABLE_BANKING_APP_ID and ENABLE_BANKING_PRIVATE_KEY (the .pem file Enable Banking gives you) in Vercel, and add
 * <your site>/api/bank/callback as a redirect URL on the Enable Banking application.
 */

const API = () => (process.env.ENABLE_BANKING_API_BASE || "https://api.enablebanking.com").replace(/\/$/, "");
export const BANK_CALLBACK = "/api/bank/callback";
export const redirectUrl = () => `${mainOrigin()}${BANK_CALLBACK}`;

function privateKey() {
  let pem = (process.env.ENABLE_BANKING_PRIVATE_KEY || "").trim();
  if (!pem) return null;
  if (!pem.includes("-----BEGIN")) pem = Buffer.from(pem, "base64").toString("utf8"); // pasted as base64
  pem = pem.replace(/\\n/g, "\n"); // pasted on one line
  try { return createPrivateKey(pem); } catch { return null; }
}
export function bankReady() {
  return !!(process.env.ENABLE_BANKING_APP_ID?.trim() && privateKey());
}
export function bankSetupProblem(): string | null {
  if (!process.env.ENABLE_BANKING_APP_ID?.trim()) return "ENABLE_BANKING_APP_ID isn't set.";
  if (!process.env.ENABLE_BANKING_PRIVATE_KEY?.trim()) return "ENABLE_BANKING_PRIVATE_KEY isn't set.";
  if (!privateKey()) return "ENABLE_BANKING_PRIVATE_KEY isn't a valid private key. Paste the whole .pem file, including the BEGIN and END lines.";
  return null;
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
let cached: { jwt: string; exp: number } | null = null;
function token() {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.jwt;
  const key = privateKey(), kid = process.env.ENABLE_BANKING_APP_ID?.trim();
  if (!key || !kid) throw new HttpError(503, "Bank connections aren't set up yet.");
  const body = `${b64({ typ: "JWT", alg: "RS256", kid })}.${b64({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: now + 3600 })}`;
  const jwt = `${body}.${rsaSign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`;
  cached = { jwt, exp: now + 3600 };
  return jwt;
}

export type Psu = { ip?: string; agent?: string } | null;
export class BankError extends Error { constructor(public status: number, message: string, public expired = false) { super(message); } }

async function eb<T>(method: string, path: string, body?: unknown, psu?: Psu): Promise<T> {
  const headers: Record<string, string> = { authorization: `Bearer ${token()}`, accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  // When the host is here in person, banks let us read more often.
  if (psu?.ip) headers["psu-ip-address"] = psu.ip;
  if (psu?.agent) headers["psu-user-agent"] = psu.agent.slice(0, 300);
  let res: Response;
  try {
    res = await fetch(API() + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new BankError(502, "Couldn't reach Enable Banking. Please try again.");
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const d = (data ?? {}) as { message?: string; error?: string; detail?: unknown };
    const raw = `${d.error ?? ""} ${d.message ?? ""} ${typeof d.detail === "string" ? d.detail : ""}`.trim();
    const expired = /EXPIRED_SESSION|CLOSED_SESSION|REVOKED|session.*(expired|closed|not authori[sz]ed)/i.test(raw + text.slice(0, 300));
    if (res.status === 429) throw new BankError(429, "The bank asked us to slow down. We'll try again later.");
    if (expired) throw new BankError(401, "The bank connection has expired. Please reconnect.", true);
    if (res.status === 401 || res.status === 403) throw new BankError(res.status, "Enable Banking didn't accept our app details. Check ENABLE_BANKING_APP_ID and the private key.");
    console.error("Enable Banking", method, path, res.status, text.slice(0, 500));
    throw new BankError(res.status, raw ? `The bank said: ${raw.slice(0, 200)}` : `Enable Banking returned an error (${res.status}).`);
  }
  return data as T;
}

/* ---------- banks ---------- */

export type Aspsp = { name: string; country: string; logo?: string; psu_types?: string[]; maximum_consent_validity?: number; beta?: boolean };
let banks: { at: number; list: Aspsp[] } | null = null;
export async function ukBanks(): Promise<Aspsp[]> {
  if (banks && Date.now() - banks.at < 3_600_000) return banks.list;
  const r = await eb<{ aspsps?: Aspsp[] }>("GET", "/aspsps?country=GB");
  const list = (r.aspsps ?? []).map((a) => ({ name: a.name, country: a.country, logo: a.logo, psu_types: a.psu_types, maximum_consent_validity: a.maximum_consent_validity, beta: a.beta }))
    .sort((a, b) => a.name.localeCompare(b.name));
  banks = { at: Date.now(), list };
  return list;
}

/* ---------- storage ---------- */

const SCHEMA = `
create table if not exists bank_connections (
  id uuid primary key default gen_random_uuid(),
  bank text not null,
  country text not null default 'GB',
  psu_type text not null default 'personal',
  session_enc text not null,              -- Enable Banking session id, encrypted
  accounts jsonb not null default '[]',   -- [{ uid, name, number, currency }]
  status text not null default 'active',  -- active | expired
  valid_until timestamptz,
  last_sync timestamptz,
  last_error text not null default '',
  reminded_at timestamptz,
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists bank_transactions (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references bank_connections(id) on delete cascade,
  account_uid text not null,
  tx_key text not null,
  booked_on date,
  amount numeric(12,2) not null,          -- negative when money left the account
  currency text not null default 'GBP',
  counterparty text not null default '',
  description text not null default '',
  bill_id uuid,                           -- the bill this payment was matched to
  period date,
  created_at timestamptz not null default now(),
  unique (connection_id, account_uid, tx_key)
);
create table if not exists bank_pending (
  nonce text primary key,
  bank text not null,
  country text not null,
  psu_type text not null,
  created_by text not null default '',
  created_at timestamptz not null default now()
);
alter table bill_periods add column if not exists source text not null default '';
alter table bank_connections add column if not exists provider text not null default 'enable'; -- enable | endute
alter table bank_connections add column if not exists last_read int not null default 0; -- payments read on the last check
alter table bank_transactions add column if not exists state text not null default 'booked'; -- booked | declined
alter table bank_transactions add column if not exists brand_domain text not null default ''; -- e.g. octopus.energy, for the logo
create table if not exists bank_dd_suggestions (
  id uuid primary key default gen_random_uuid(),
  payee_key text not null unique,          -- the payee's name, squashed
  payee text not null,
  amount numeric(12,2),
  last_on date,
  days int[] not null default '{}',        -- days of the month it has come out
  seen int not null default 0,
  dismissed boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table bank_dd_suggestions add column if not exists brand_domain text not null default '';
-- A payment out that names no bill but is close to a rent bill's amount: kept for up to 45 days so rent paid to a person can still be found.
alter table bank_transactions add column if not exists candidate boolean not null default false;
alter table bank_transactions add column if not exists ai_checked boolean not null default false;
alter table bank_transactions add column if not exists matched_by text not null default ''; -- name | payee | amount | ai
-- Who a bill is paid to, learned from payments matched to it (rent often goes to a person, not a company).
create table if not exists bill_payees (
  bill_id uuid not null,
  payee_key text not null,
  payee text not null default '',
  source text not null default '',
  created_at timestamptz not null default now(),
  primary key (bill_id, payee_key)
);
-- The usual amount, changed because the last payments out of the bank were a new amount.
create table if not exists bill_amount_changes (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null,
  old_amount numeric(10,2),
  new_amount numeric(10,2) not null,
  seen_on date,
  undone boolean not null default false,
  created_at timestamptz not null default now()
);
alter table bill_accounts add column if not exists amount_edited_at timestamptz;
-- The host said this payment isn't for any bill (or unlinked it), so it's never matched automatically.
alter table bank_transactions add column if not exists dismissed boolean not null default false;
`;
type Sql = Awaited<ReturnType<typeof billsDb>>;
const ready = new WeakMap<object, Promise<void>>();
async function bankDb(accountId: string): Promise<Sql> {
  const t = await billsDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

/* ---------- connecting ---------- */

// The bank sends the host back to the main site with our `state`; it says which TrustiHost account this is for.
const stateKey = () => createHmac("sha256", "trustihost-bank-state:" + (process.env.SESSION_SECRET || "")).update("k").digest();
const signState = (s: string) => createHmac("sha256", stateKey()).update(s).digest("base64url").slice(0, 32);
export function readState(state: string | null): { accountId: string; nonce: string } | null {
  const [accountId, nonce, mac] = (state || "").split(".");
  if (!accountId || !nonce || !mac || !/^[0-9a-f-]{36}$/i.test(accountId)) return null;
  const want = Buffer.from(signState(`${accountId}.${nonce}`)), got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got) ? { accountId, nonce } : null;
}

/** Starts linking a bank: returns the bank's sign-in page to send the host to. */
export async function startConnect(accountId: string, bank: string, psuType: string, who: string, psu: Psu) {
  const list = await ukBanks();
  const a = list.find((x) => x.name === bank);
  if (!a) throw new HttpError(400, "Pick your bank from the list.");
  const type = psuType === "business" && (a.psu_types ?? ["personal", "business"]).includes("business") ? "business" : "personal";
  const t = await bankDb(accountId);
  await t`delete from bank_pending where created_at < now() - interval '1 day'`;
  const nonce = randomBytes(16).toString("base64url");
  await t`insert into bank_pending (nonce, bank, country, psu_type, created_by) values (${nonce}, ${a.name}, ${a.country}, ${type}, ${who})`;
  // Ask for as long as the bank allows (UK banks: usually 90 days), at most 180 days.
  const secs = Math.min(a.maximum_consent_validity || 90 * 86400, 180 * 86400);
  const validUntil = new Date(Date.now() + secs * 1000 - 60_000).toISOString();
  const r = await eb<{ url: string }>("POST", "/auth", {
    access: { valid_until: validUntil }, aspsp: { name: a.name, country: a.country }, psu_type: type,
    state: `${accountId}.${nonce}.${signState(`${accountId}.${nonce}`)}`, redirect_url: redirectUrl(),
  }, psu);
  if (!r?.url) throw new HttpError(502, "Enable Banking didn't give us the bank's sign-in page.");
  return r.url;
}

type SessionAccount = { uid?: string; account_id?: { iban?: string; other?: { identification?: string } }; name?: string; details?: string; product?: string; currency?: string; usage?: string };
const lastDigits = (s: string | undefined) => (s ? s.replace(/\s/g, "").slice(-4) : "");

/** The bank sent the host back with a code: turn it into a connection. */
export async function finishConnect(accountId: string, nonce: string, code: string) {
  const t = await bankDb(accountId);
  const [p] = await t<{ bank: string; country: string; psu_type: string; created_by: string }[]>`delete from bank_pending where nonce = ${nonce} returning bank, country, psu_type, created_by`;
  if (!p) throw new HttpError(400, "That bank link has already been used or is too old. Please try connecting again.");
  const s = await eb<{ session_id: string; accounts?: SessionAccount[]; access?: { valid_until?: string } }>("POST", "/sessions", { code });
  if (!s?.session_id) throw new HttpError(502, "The bank didn't confirm the connection. Please try again.");
  const accounts = (s.accounts ?? []).filter((x) => x.uid).map((x) => ({
    uid: x.uid!, name: x.name || x.product || x.details || "Account", number: lastDigits(x.account_id?.iban || x.account_id?.other?.identification), currency: x.currency || "GBP",
  }));
  const validUntil = s.access?.valid_until ? new Date(s.access.valid_until) : null;
  const [c] = await t<{ id: string }[]>`insert into bank_connections (bank, country, psu_type, session_enc, accounts, valid_until, created_by)
    values (${p.bank}, ${p.country}, ${p.psu_type}, ${encrypt(s.session_id)}, ${t.json(accounts)}, ${validUntil && !isNaN(+validUntil) ? validUntil : null}, ${p.created_by}) returning id`;
  // Close any older, expired connection to the same bank: this one replaces it.
  const old = await t<{ id: string; session_enc: string }[]>`select id, session_enc from bank_connections where bank = ${p.bank} and id <> ${c.id} and status = 'expired'`;
  for (const o of old) { await closeSession(o.session_enc); await t`delete from bank_connections where id = ${o.id}`; }
  return c.id;
}

/**
 * Owner account only: links the bank accounts already connected in the owner's Endute app (personal use).
 * Each bank gets its own connection, so they show and sync separately.
 */
export async function connectEndute(accountId: string, who: string) {
  if (!enduteReady()) throw new HttpError(503, "Endute isn't set up yet. Add ENDUTE_API_KEY in Vercel, then redeploy.");
  const list = await wrapEndute(() => enduteAccounts());
  if (!list.length) throw new HttpError(400, "Endute didn't return any bank accounts for this API key. Connect your bank in the Endute app (and switch the accounts on for Connect), then try again.");
  const byBank = new Map<string, Connection["accounts"]>();
  for (const a of list) {
    const bank = (a.institution || "").trim() || "Bank";
    const accs = byBank.get(bank) ?? [];
    accs.push({ uid: a.id, name: a.name || bank, number: lastDigits(a.masked_identifier ?? ""), currency: a.currency || "GBP" });
    byBank.set(bank, accs);
  }
  const t = await bankDb(accountId);
  const ids: string[] = [];
  for (const [bank, accounts] of byBank) {
    const [old] = await t<{ id: string }[]>`select id from bank_connections where provider = 'endute' and bank = ${bank}`;
    if (old) {
      await t`update bank_connections set accounts = ${t.json(accounts)}, status = 'active', last_error = '' where id = ${old.id}`;
      ids.push(old.id);
    } else {
      const [c] = await t<{ id: string }[]>`insert into bank_connections (bank, country, psu_type, session_enc, accounts, provider, created_by)
        values (${bank}, 'GB', 'personal', '', ${t.json(accounts)}, 'endute', ${who}) returning id`;
      ids.push(c.id);
    }
  }
  // Banks no longer in Endute (or the old single combined entry) are removed; bills already marked stay as they are.
  await t`delete from bank_connections where provider = 'endute' and not (id::text = any(${t.array(ids)}))`;
  return ids;
}
async function wrapEndute<T>(f: () => Promise<T>): Promise<T> {
  try { return await f(); } catch (e) { if (e instanceof EnduteError) throw new BankError(e.status, e.message); throw e; }
}
/** Turns an Endute transaction into the shape we already store. */
function fromEndute(x: EnduteTx): RawTx {
  const n = Number(x.amount);
  return {
    transaction_id: x.id, transaction_amount: { amount: String(Math.abs(n)), currency: x.currency || "GBP" }, credit_debit_indicator: n < 0 ? "DBIT" : "CRDT",
    creditor: { name: x.counterparty || x.enrichment?.merchant_name || "" }, debtor: { name: x.counterparty || x.enrichment?.merchant_name || "" },
    remittance_information: [x.description || "", x.enrichment?.merchant_name && x.enrichment.merchant_name !== x.counterparty ? x.enrichment.merchant_name : ""].filter(Boolean),
    booking_date: x.booking_date || undefined, value_date: x.value_date || undefined, status: "BOOK", mandate_id: x.mandate_id || undefined, brand_domain: x.enrichment?.brand_domain || undefined,
    bank_transaction_code: { description: [x.bank_transaction_code, x.proprietary_bank_transaction_code].filter(Boolean).join(" ") },
  };
}

async function closeSession(enc: string) {
  const id = decrypt(enc);
  if (id) await eb("DELETE", `/sessions/${encodeURIComponent(id)}`).catch(() => {});
}

export async function disconnect(accountId: string, id: string) {
  const t = await bankDb(accountId);
  const [c] = await t<{ session_enc: string; provider: string }[]>`select session_enc, provider from bank_connections where id = ${id}`;
  if (!c) throw new HttpError(404, "Bank connection not found.");
  if (c.provider !== "endute" && bankReady()) await closeSession(c.session_enc);
  await t`delete from bank_connections where id = ${id}`; // its payments go too; bills already marked stay marked
}

export type Connection = { id: string; provider: string; last_read: number; bank: string; status: string; valid_until: string | null; last_sync: string | null; last_error: string;
  accounts: { uid: string; name: string; number: string; currency: string }[]; matched: number; recent: { booked_on: string | null; amount: number; counterparty: string; description: string; bill: string | null }[] };

export async function connections(accountId: string): Promise<Connection[]> {
  const t = await bankDb(accountId);
  const rows = await t<{ id: string; provider: string; last_read: number; bank: string; status: string; valid_until: Date | null; last_sync: Date | null; last_error: string; accounts: Connection["accounts"] }[]>`
    select id, provider, last_read, bank, status, valid_until, last_sync, last_error, accounts from bank_connections order by created_at`;
  const out: Connection[] = [];
  for (const r of rows) {
    const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from bank_transactions where connection_id = ${r.id} and bill_id is not null`;
    const recent = await t<{ booked_on: string | null; amount: string; counterparty: string; description: string; bill: string | null; state: string }[]>`
      select to_char(x.booked_on, 'YYYY-MM-DD') as booked_on, x.amount, x.counterparty, x.description, x.state,
        case when b.id is null then null else b.service || ' · ' || b.place end as bill
      from bank_transactions x left join bill_accounts b on b.id = x.bill_id
      where x.connection_id = ${r.id} and x.bill_id is not null order by x.booked_on desc nulls last, x.created_at desc limit 10`;
    out.push({ id: r.id, provider: r.provider, last_read: r.last_read, bank: r.bank, status: r.status, valid_until: r.valid_until?.toISOString() ?? null, last_sync: r.last_sync?.toISOString() ?? null,
      last_error: r.last_error, accounts: r.accounts, matched: n, recent: recent.map((x) => ({ ...x, amount: Number(x.amount) })) });
  }
  return out;
}

/* ---------- reading payments ---------- */

type RawTx = {
  entry_reference?: string; transaction_id?: string; transaction_amount?: { amount?: string; currency?: string }; credit_debit_indicator?: string;
  creditor?: { name?: string }; debtor?: { name?: string }; remittance_information?: string[] | string; booking_date?: string; value_date?: string;
  transaction_date?: string; status?: string; bank_transaction_code?: { description?: string; code?: string; sub_code?: string }; mandate_id?: string; brand_domain?: string;
};
const MAX_PAGES = 20;

/** Reads new payments for one connection and matches them to bills. `psu` is set when the host pressed "Check now". */
export async function syncConnection(accountId: string, id: string, psu: Psu = null) {
  const t = await bankDb(accountId);
  const [c] = await t<{ id: string; session_enc: string; accounts: Connection["accounts"]; last_sync: Date | null; status: string; provider: string }[]>`
    select id, session_enc, accounts, last_sync, status, provider from bank_connections where id = ${id}`;
  if (!c) throw new HttpError(404, "Bank connection not found.");
  if (c.status === "expired") throw new HttpError(409, "This bank connection has expired. Reconnect it to keep bills up to date.");
  // Endute reads from its own copy, so it can always look back 90 days: bills added later still find older payments.
  const back = c.provider === "endute" || !c.last_sync ? Date.now() - 90 * 86400_000 : +c.last_sync - 7 * 86400_000;
  const from = new Date(back).toISOString().slice(0, 10);
  let added = 0, read = 0;
  // Only payments that belong to one of the host's bills are kept; everything else in the account is ignored.
  const bills = await activeBills(t);
  try {
    if (c.provider === "endute") {
      if (!enduteReady()) throw new BankError(503, "Endute isn't set up. Add ENDUTE_API_KEY in Vercel.");
      for (const acc of c.accounts) for (const x of await wrapEndute(() => enduteTransactions(acc.uid, from))) { read++; added += await store(t, c.id, acc.uid, fromEndute(x), bills); }
    } else for (const acc of c.accounts) {
      let path = `/accounts/${encodeURIComponent(acc.uid)}/transactions?date_from=${from}`;
      for (let page = 0; page < MAX_PAGES; page++) {
        const r = await eb<{ transactions?: RawTx[]; continuation_key?: string | null }>("GET", path, undefined, psu);
        for (const x of r.transactions ?? []) { read++; added += await store(t, c.id, acc.uid, x, bills); }
        if (!r.continuation_key) break;
        path = `/accounts/${encodeURIComponent(acc.uid)}/transactions?date_from=${from}&continuation_key=${encodeURIComponent(r.continuation_key)}`;
      }
    }
  } catch (e) {
    if (e instanceof BankError) {
      await t`update bank_connections set last_error = ${e.message}, status = ${e.expired ? "expired" : "active"} where id = ${c.id}`;
      if (e.expired) await remind(accountId, c.id, true);
    }
    throw e;
  }
  await t`update bank_connections set last_sync = now(), last_error = '', last_read = ${read} where id = ${c.id}`;
  const matched = await matchBills(accountId);
  return { added, matched, read, bills: bills.length };
}

type BillKey = { id: string; supplier: string; account_ref: string; service: string; amount: string | null; payees: string[] };
/** The bills still tracked, with the payees each one has been paid to before. */
async function activeBills(t: Sql): Promise<BillKey[]> {
  const bills = await t<Omit<BillKey, "payees">[]>`select id::text, supplier, account_ref, service, amount from bill_accounts where active`;
  const payees = await t<{ bill_id: string; payee_key: string }[]>`select bill_id::text, payee_key from bill_payees`;
  return bills.map((b) => ({ ...b, payees: payees.filter((p) => p.bill_id === b.id).map((p) => p.payee_key) }));
}
const isRent = (b: { service: string; supplier: string }) => RENT.test(`${b.service} ${b.supplier}`);
/** A rent bill whose usual amount is within 20% of this payment. */
const nearRent = (b: BillKey, paid: number) => { const u = Number(b.amount); return isRent(b) && u >= 50 && Math.abs(paid - u) <= u * 0.2; };

/** Booked = money moved. Declined = the bank rejected or cancelled it. Anything still pending is skipped until it settles. */
function stateOf(status: string | undefined): "booked" | "declined" | null {
  if (!status || /^(BOOK|booked)$/i.test(status)) return "booked";
  if (/^(RJCT|CNCL|rejected|declined|cancell?ed|failed)$/i.test(status)) return "declined";
  return null;
}

async function store(t: Sql, connectionId: string, uid: string, x: RawTx, bills: BillKey[]) {
  const state = stateOf(x.status);
  if (!state) return 0;
  const n = Number(x.transaction_amount?.amount);
  if (!Number.isFinite(n)) return 0;
  const out = x.credit_debit_indicator === "DBIT";
  const amount = out ? -Math.abs(n) : Math.abs(n);
  const party = (out ? x.creditor?.name : x.debtor?.name) || "";
  const rem = x.remittance_information;
  const description = (Array.isArray(rem) ? rem.filter(Boolean).join(" ") : rem || "") || x.bank_transaction_code?.description || "";
  const date = x.booking_date || x.value_date || x.transaction_date || null;
  const brand = cleanDomain(x.brand_domain);
  let candidate = false;
  if (!bills.some((b) => score(b, { counterparty: party, description, amount }) > 0)) {
    // Not one of the host's bills, so the payment itself is never stored. A direct debit is still noted by payee alone,
    // so Bills can suggest adding it.
    if (out && state === "booked" && party && date && isDirectDebit(x, description)) await noteDirectDebit(t, party, Math.abs(n), date.slice(0, 10), `${connectionId}|${uid}|${x.entry_reference || x.transaction_id || date}`, brand);
    // Every other payment out is kept for 60 days, so rent paid to a person can be found by amount and date, and the
    // host can see their payments in Bills → Bank and match one to a bill themselves. Money in isn't kept.
    if (!(out && state === "booked")) return 0;
    candidate = true;
  }
  const key = x.entry_reference || x.transaction_id || `${date}|${amount}|${party}|${description}`.slice(0, 300);
  const r = await t`insert into bank_transactions (connection_id, account_uid, tx_key, booked_on, amount, currency, counterparty, description, state, brand_domain, candidate)
    values (${connectionId}, ${uid}, ${key.slice(0, 300)}, ${date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null}, ${amount},
      ${x.transaction_amount?.currency || "GBP"}, ${party.slice(0, 200)}, ${description.slice(0, 500)}, ${state}, ${brand}, ${candidate})
    on conflict (connection_id, account_uid, tx_key) do update set state = excluded.state, brand_domain = excluded.brand_domain
      where bank_transactions.state <> excluded.state or bank_transactions.brand_domain <> excluded.brand_domain`;
  return r.count;
}

const DD = /\bDD\b|\bDDR\b|direct\s*debit|PMNT-ICDT-DMCT|PMNT-RDDT|RDDT|\bBACS\s*DD/i;
function isDirectDebit(x: RawTx, description: string) {
  return !!x.mandate_id || DD.test(`${description} ${x.bank_transaction_code?.description ?? ""} ${x.bank_transaction_code?.code ?? ""}-${x.bank_transaction_code?.sub_code ?? ""}`);
}
// Each payment is counted once, even though a sync re-reads the last 90 days.
const seenDd = new Set<string>();
const cleanDomain = (d?: string | null) => { const x = (d || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0]; return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(x) ? x.slice(0, 100) : ""; };
async function noteDirectDebit(t: Sql, payee: string, amount: number, on: string, txKey: string, brand = "") {
  const key = squash(payee).slice(0, 60);
  if (key.length < 3) return;
  const day = Number(on.slice(8, 10));
  const [row] = await t<{ last_on: string | null }[]>`select to_char(last_on, 'YYYY-MM-DD') as last_on from bank_dd_suggestions where payee_key = ${key}`;
  if (brand) await t`update bank_dd_suggestions set brand_domain = ${brand} where payee_key = ${key} and brand_domain = ''`;
  if (row?.last_on && row.last_on >= on) return; // already counted this one or a later one
  if (seenDd.has(txKey)) return;
  seenDd.add(txKey);
  await t`insert into bank_dd_suggestions (payee_key, payee, amount, last_on, days, seen)
    values (${key}, ${payee.slice(0, 120)}, ${amount}, ${on}, ${[day]}, 1)
    on conflict (payee_key) do update set amount = excluded.amount, last_on = excluded.last_on, seen = bank_dd_suggestions.seen + 1,
      days = (bank_dd_suggestions.days || excluded.days)[greatest(1, array_length(bank_dd_suggestions.days, 1) - 4):], updated_at = now()`;
  if (brand) await t`update bank_dd_suggestions set brand_domain = ${brand} where payee_key = ${key}`;
}

export type DdSuggestion = { id: string; payee: string; amount: number | null; day: number; last_on: string | null; seen: number; brand_domain: string };
/** Direct debits that come out of a connected account but aren't a bill yet. */
export async function ddSuggestions(accountId: string): Promise<DdSuggestion[]> {
  const t = await bankDb(accountId);
  const bills = await activeBills(t);
  const rows = await t<{ id: string; payee: string; amount: string | null; days: number[]; last_on: string | null; seen: number; brand_domain: string }[]>`
    select id, payee, amount, days, to_char(last_on, 'YYYY-MM-DD') as last_on, seen, brand_domain from bank_dd_suggestions
    where not dismissed and last_on > now() - interval '75 days' order by last_on desc limit 30`;
  return rows.filter((r) => !bills.some((b) => score(b, { counterparty: r.payee, description: "", amount: r.amount }) > 0))
    .map((r) => ({ id: r.id, payee: r.payee, amount: r.amount === null ? null : Number(r.amount), day: median(r.days), last_on: r.last_on, seen: r.seen, brand_domain: r.brand_domain }));
}
export async function dismissSuggestion(accountId: string, id: string) {
  const t = await bankDb(accountId);
  await t`update bank_dd_suggestions set dismissed = true where id = ${id}`;
}
const median = (xs: number[]) => { const a = [...xs].filter((n) => n > 0).sort((p, q) => p - q); return a.length ? a[Math.floor((a.length - 1) / 2)] : 1; };

/* ---------- matching payments to bills ---------- */

const STOP = new Set(["ltd", "limited", "plc", "llp", "the", "and", "co", "uk", "group", "services", "service", "energy", "water", "council", "dd", "direct", "debit", "payment", "bill", "bills", "account", "online", "mobile", "broadband"]);
export const words = (s: string) => s.toLowerCase().replace(/&/g, " ").split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
const RENT = /\b(rent(s|al)?|landlord)\b/i;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** How sure we are that this payment is for this bill: 0 means not at all. */
export function score(bill: { supplier: string; account_ref: string; service: string; amount?: string | number | null; payees?: string[] }, tx: { counterparty: string; description: string; amount?: string | number | null }) {
  const hay = `${tx.counterparty} ${tx.description}`;
  const flat = squash(hay);
  let s = 0;
  // Paid to the same person or company as an earlier payment for this bill.
  const payee = squash(tx.counterparty);
  if (payee.length >= 3 && bill.payees?.includes(payee)) s += 3;
  const ref = squash(bill.account_ref);
  if (ref.length >= 5 && flat.includes(ref)) s += 3;
  const sup = squash(bill.supplier);
  if (sup.length >= 4 && flat.includes(sup)) s += 2;
  else {
    const w = words(bill.supplier);
    const have = new Set(words(hay));
    if (w.length && w.some((x) => have.has(x) || (x.length >= 5 && flat.includes(x)))) s += 2;
  }
  if (!s && /council\s*tax/i.test(bill.service) && /council|borough|ctax|c\.?\s*tax/i.test(hay)) s += 1;
  if (!s && RENT.test(`${bill.service} ${bill.supplier}`)) {
    // Rent often goes to a person or an agent by standing order: match on "rent" in the payment here. A payment that only
    // matches on amount is checked later against every other payment near the rent (see matchRent), so a sofa that happens
    // to cost about the same isn't taken for the rent.
    const usual = bill.amount == null || bill.amount === "" ? null : Number(bill.amount);
    const paid = tx.amount == null ? null : Math.abs(Number(tx.amount));
    const close = (pct: number) => usual != null && paid != null && Number.isFinite(paid) && Math.abs(paid - usual) <= usual * pct;
    if (RENT.test(hay) && (usual == null || paid == null || close(0.15))) s += 1;
  }
  return s;
}

const addMonths = (m: string, by: number) => { const [y, mm] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mm - 1 + by, 1)); return d.toISOString().slice(0, 10); };
const daysBetween = (a: string, b: string) => Math.abs(+new Date(a + "T00:00:00Z") - +new Date(b + "T00:00:00Z")) / 86400_000;

/**
 * Marks bills paid from matching payments out of the account. A payment counts for the month whose due date is closest
 * (within 25 days). We never overwrite a month the host has marked paid or a problem; a refund of a matched payment within
 * three weeks (a returned direct debit) marks that month as a problem.
 */
export async function matchBills(accountId: string) {
  const t = await bankDb(accountId);
  const rows = await t<Omit<MatchBill, "payees">[]>`
    select id::text, supplier, account_ref, service, place, frequency, to_char(first_due, 'YYYY-MM-DD') as first_due, created_at, amount, bank_account from bill_accounts where active`;
  if (!rows.length) return 0;
  const payees = await t<{ bill_id: string; payee_key: string }[]>`select bill_id::text, payee_key from bill_payees`;
  const bills: MatchBill[] = rows.map((b) => ({ ...b, payees: payees.filter((p) => p.bill_id === b.id).map((p) => p.payee_key) }));
  const txs = await t<Tx[]>`
    select id, to_char(booked_on, 'YYYY-MM-DD') as booked_on, amount, counterparty, description, state, account_uid, candidate from bank_transactions
    where bill_id is null and not dismissed and booked_on is not null and booked_on > now() - interval '120 days' order by booked_on`;
  let marked = 0;
  for (const x of txs) {
    const amount = Number(x.amount);
    const named = bills.map((b) => ({ b, s: score(b, x) })).filter((c) => c.s > 0);
    if (!named.length) {
      // Kept for the rent check below while it's recent; otherwise it no longer belongs to any bill.
      if (!(x.candidate && daysBetween(x.booked_on, today()) <= KEEP_DAYS)) await t`delete from bank_transactions where id = ${x.id}`;
      continue;
    }
    // A bill set to be paid from one account only counts payments out of that account.
    const cands = named.filter((c) => !c.b.bank_account || c.b.bank_account === x.account_uid);
    if (!cands.length) continue;
    // Prefer the strongest name match, then the closest usual amount.
    cands.sort((p, q) => q.s - p.s || Math.abs(Math.abs(amount) - Number(p.b.amount ?? Math.abs(amount))) - Math.abs(Math.abs(amount) - Number(q.b.amount ?? Math.abs(amount))));
    // Only a weak hint (e.g. "RENT" in the reference) that fits two bills equally: left for the rent check below.
    if (cands[0].s <= 1 && cands[1]?.s === cands[0].s) continue;
    const b = cands[0].b;
    if (amount < 0) {
      let best: { period: string; gap: number } | null = null;
      for (const by of [-1, 0, 1]) {
        const period = addMonths(x.booked_on.slice(0, 7), by);
        if (!dueIn(b, period)) continue;
        const gap = gapTo(b, period, x.booked_on);
        if (gap <= 25 && (!best || gap < best.gap)) best = { period, gap };
      }
      if (!best) continue;
      const pay = Math.abs(amount);
      if (x.state === "declined") {
        // The bank refused this payment: orange, unless the host or an earlier payment already marked the month paid.
        const note = `Your bank declined a payment of £${pay.toFixed(2)} to ${x.counterparty || b.supplier || "the supplier"} on ${x.booked_on}.`;
        const [done] = await t<{ id: string }[]>`
          insert into bill_periods (account_id, period, status, amount, note, paid_on, updated_by, source)
          values (${b.id}, ${best.period}, 'problem', ${pay}, ${note}, null, 'Bank', 'bank')
          on conflict (account_id, period) do update set status = 'problem', note = excluded.note, paid_on = null, updated_by = 'Bank', source = 'bank', updated_at = now()
          where bill_periods.status = 'unpaid'
          returning id`;
        await t`update bank_transactions set bill_id = ${b.id}, period = ${best.period} where id = ${x.id}`;
        if (done) marked++;
        continue;
      }
      // How it was found: the payee seen before, the rent amount (no supplier name in the payment), or the supplier's name.
      const how = b.payees.includes(squash(x.counterparty)) ? "payee" : isRent(b) && score({ ...b, service: "", amount: null, payees: [] }, x) === 0 ? "amount" : "name";
      if (await markPaid(t, b, x, best.period, `Matched to a bank payment to ${x.counterparty || "the supplier"} on ${x.booked_on}.`, how)) marked++;
    } else if (x.state === "booked") {
      // Money back from a supplier we paid recently, for the same amount: the payment bounced.
      const [paid] = await t<{ period: string }[]>`
        select to_char(period, 'YYYY-MM-DD') as period from bank_transactions
        where bill_id = ${b.id} and amount = ${-amount} and booked_on between ${x.booked_on}::date - 21 and ${x.booked_on}::date order by booked_on desc limit 1`;
      if (!paid) continue;
      await t`update bill_periods set status = 'problem', paid_on = null, updated_by = 'Bank', source = 'bank', updated_at = now(),
        note = ${`The bank sent this payment back on ${x.booked_on}. Check with ${b.supplier || "the supplier"}.`}
        where account_id = ${b.id} and period = ${paid.period} and source = 'bank'`;
      await t`update bank_transactions set bill_id = ${b.id}, period = ${paid.period} where id = ${x.id}`;
      marked++;
    }
  }
  marked += await matchRent(t, bills);
  await learnAmounts(accountId, t).catch((e) => console.error("bill amount learning failed", e));
  return marked;
}

type MatchBill = { id: string; supplier: string; account_ref: string; service: string; place: string; frequency: string; first_due: string | null; created_at: Date; amount: string | null; bank_account: string; payees: string[] };
type Tx = { id: string; booked_on: string; amount: string; counterparty: string; description: string; state: string; account_uid: string; candidate: boolean };
const today = () => new Date().toISOString().slice(0, 10);

/** Marks one month paid from a payment, links the payment to the bill, and (for rent) remembers who it was paid to. */
async function markPaid(t: Sql, b: MatchBill, x: Tx, period: string, note: string, how: string) {
  const pay = Math.abs(Number(x.amount));
  const [done] = await t<{ id: string }[]>`
    insert into bill_periods (account_id, period, status, amount, note, paid_on, updated_by, source)
    values (${b.id}, ${period}, 'paid', ${pay}, ${note}, ${x.booked_on}, 'Bank', 'bank')
    on conflict (account_id, period) do update set status = 'paid', amount = excluded.amount, note = excluded.note, paid_on = excluded.paid_on,
      updated_by = 'Bank', source = 'bank', updated_at = now()
    where bill_periods.status = 'unpaid' or (bill_periods.status = 'problem' and bill_periods.source = 'bank')
    returning id`;
  await t`update bank_transactions set bill_id = ${b.id}, period = ${period}, candidate = false, matched_by = ${how} where id = ${x.id}`;
  const key = squash(x.counterparty).slice(0, 80);
  if (isRent(b) && key.length >= 3 && done) {
    await t`insert into bill_payees (bill_id, payee_key, payee, source) values (${b.id}, ${key}, ${x.counterparty.slice(0, 120)}, ${how}) on conflict do nothing`;
    if (!b.payees.includes(key)) b.payees.push(key);
  }
  return !!done;
}

/* ---------- rent paid to a person: match on amount and date, with the AI for the unclear ones ---------- */

/**
 * Rent bills still unpaid for last month or this month, against payments out that named no bill but are within 20% of the
 * rent and 10 days of its due date. One clear payment (within 2% and 5 days) is matched straight away; when it isn't
 * clear, the AI looks at the payee and reference and picks one, only when it is confident.
 */
async function matchRent(t: Sql, bills: MatchBill[]) {
  const rent = bills.filter((b) => isRent(b) && Number(b.amount) >= 50);
  if (!rent.length) return 0;
  const pool = await t<(Tx & { ai_checked: boolean })[]>`
    select id, to_char(booked_on, 'YYYY-MM-DD') as booked_on, amount, counterparty, description, state, account_uid, candidate, ai_checked from bank_transactions
    where bill_id is null and candidate and not dismissed and state = 'booked' and amount < 0 and booked_on > now() - interval '45 days'`;
  if (!pool.length) return 0;
  const now = today();
  type Need = { b: MatchBill; period: string; due: string; cands: { x: Tx; diff: number; gap: number }[] };
  const needs: Need[] = [];
  for (const b of rent) for (const by of [-1, 0]) {
    const period = addMonths(now.slice(0, 7), by);
    if (!dueIn(b, period)) continue;
    const due = effDue(b, period)!;
    if (daysBetween(due, now) > 40 || due > addDays(now, 3)) continue;
    const [st] = await t<{ status: string }[]>`select status from bill_periods where account_id = ${b.id} and period = ${period}`;
    if (st && st.status !== "unpaid") continue;
    const usual = Number(b.amount);
    const cands = pool.filter((x) => !b.bank_account || b.bank_account === x.account_uid)
      .map((x) => ({ x, diff: Math.abs(Math.abs(Number(x.amount)) - usual) / usual, gap: gapTo(b, period, x.booked_on) }))
      .filter((c) => c.diff <= 0.2 && c.gap <= 10);
    if (cands.length) needs.push({ b, period, due, cands });
  }
  let marked = 0;
  const used = new Set<string>();
  const unclear: Need[] = [];
  for (const n of needs) {
    // Clear only when it's the one payment of exactly the rent (to the pound) within 5 days, and no other rent bill wants
    // it. Anything close but not exact (a £995 sofa against £1,000 rent) goes to the AI, or waits for the host in Bank.
    const left = n.cands.filter((c) => !used.has(c.x.id));
    const usual = Number(n.b.amount);
    const exact = left.filter((c) => Math.abs(Math.abs(Number(c.x.amount)) - usual) <= 1 && c.gap <= 5);
    const close = exact.length === 1 ? exact : [];
    const shared = close.length === 1 && needs.some((o) => o !== n && !used.has(close[0].x.id) && o.cands.some((c) => c.x.id === close[0].x.id) && Math.abs(Number(o.b.amount) - usual) <= 1 && !o.b.payees.length);
    if (close.length === 1 && !shared) {
      const { x } = close[0];
      if (await markPaid(t, n.b, x, n.period, `Matched to a £${Math.abs(Number(x.amount)).toFixed(2)} payment to ${x.counterparty || "the landlord"} on ${x.booked_on}, the same amount as the rent.`, "amount")) marked++;
      used.add(x.id);
    } else unclear.push(n);
  }
  const open = unclear.map((n) => ({ ...n, cands: n.cands.filter((c) => !used.has(c.x.id)) })).filter((n) => n.cands.length);
  // Ask the AI once per new payment, not on every bank check.
  const fresh = open.some((n) => n.cands.some((c) => !pool.find((p) => p.id === c.x.id)?.ai_checked));
  if (!fresh || !aiConfigured()) return marked;
  const txs = [...new Map(open.flatMap((n) => n.cands.map((c) => [c.x.id, c.x]))).values()];
  const picks = await matchRentPayments({
    bills: open.map((n, i) => ({ ref: `B${i + 1}`, property: n.b.place, landlord: n.b.supplier, usual: Number(n.b.amount), due: n.due, paidBefore: n.b.payees.length > 0 })),
    payments: txs.map((x, i) => ({ ref: `P${i + 1}`, date: x.booked_on, amount: Math.abs(Number(x.amount)), payee: x.counterparty, reference: x.description })),
  }).catch((e) => { console.error("AI rent matching failed", e); return null; });
  if (!picks) return marked;
  await t`update bank_transactions set ai_checked = true where id in ${t(txs.map((x) => x.id))}`;
  for (const p of picks) {
    if (p.confidence < 0.8) continue;
    const n = open[Number(p.bill.slice(1)) - 1];
    const x = txs[Number(p.payment.slice(1)) - 1];
    if (!n || !x || used.has(x.id) || !n.cands.some((c) => c.x.id === x.id)) continue;
    used.add(x.id);
    if (await markPaid(t, n.b, x, n.period, `Matched by TrustiHost AI to a £${Math.abs(Number(x.amount)).toFixed(2)} payment to ${x.counterparty || "the landlord"} on ${x.booked_on}. ${p.reason}`.slice(0, 480), "ai")) marked++;
  }
  return marked;
}
const addDays = (d: string, n: number) => new Date(+new Date(d + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
const KEEP_DAYS = 60;
/** The due date to compare payments with. A bill with no due day set counts from the 1st of the month. */
function effDue(b: { first_due: string | null; frequency: string; created_at: Date }, period: string) {
  return b.first_due ? dueIn(b, period) : period.slice(0, 7) + "-01";
}
/**
 * How far a payment is from a bill's due date in days. Without a due day, any payment in that month counts as on time,
 * and one up to a week before the month starts counts too (rent paid early).
 */
function gapTo(b: { first_due: string | null; frequency: string; created_at: Date }, period: string, on: string) {
  if (b.first_due) { const due = dueIn(b, period); return due ? daysBetween(due, on) : 99; }
  if (on.slice(0, 7) === period.slice(0, 7)) return 0;
  const start = period.slice(0, 7) + "-01";
  return on < start && daysBetween(start, on) <= 7 ? daysBetween(start, on) : 99;
}

/* ---------- learning a bill's new amount from the bank ---------- */

/**
 * When the last two payments for a bill were both the same new amount (within 2%), the usual amount changes to it and the
 * host is told. A change the host undid, or an amount they set themselves after those payments, is left alone.
 */
async function learnAmounts(accountId: string, t: Sql) {
  const bills = await t<{ id: string; service: string; supplier: string; place: string; amount: string | null; frequency: string; edited: string | null }[]>`
    select id::text, service, supplier, place, amount, frequency, to_char(amount_edited_at, 'YYYY-MM-DD') as edited from bill_accounts where active and frequency in ('monthly', 'quarterly')`;
  if (!bills.length) return 0;
  const paid = await t<{ bill_id: string; period: string; paid: string; last_on: string }[]>`
    select bill_id::text, to_char(period, 'YYYY-MM-DD') as period, sum(-amount) as paid, to_char(max(booked_on), 'YYYY-MM-DD') as last_on from bank_transactions
    where bill_id is not null and amount < 0 and state = 'booked' and period is not null and booked_on > now() - interval '200 days'
    group by bill_id, period order by period desc`;
  let changed = 0;
  for (const b of bills) {
    const [a, prev] = paid.filter((p) => p.bill_id === b.id);
    if (!a || !prev) continue;
    const x = Number(a.paid), y = Number(prev.paid), usual = b.amount == null ? null : Number(b.amount);
    if (!(x > 0) || Math.abs(x - y) > Math.max(1, x * 0.02)) continue; // not a steady new amount yet
    if (usual != null && Math.abs(x - usual) <= Math.max(1, usual * 0.03)) continue; // no real change
    if (b.edited && b.edited >= prev.last_on) continue; // the host set the amount after these payments
    const [last] = await t<{ new_amount: string; undone: boolean; created: string }[]>`
      select new_amount, undone, to_char(created_at, 'YYYY-MM-DD') as created from bill_amount_changes where bill_id = ${b.id} order by created_at desc limit 1`;
    if (last?.undone && Math.abs(Number(last.new_amount) - x) <= x * 0.02) continue; // the host undid this one
    if (last && last.created >= a.last_on) continue;
    const amt = Math.round(x * 100) / 100;
    await t`update bill_accounts set amount = ${amt} where id = ${b.id}`;
    await t`insert into bill_amount_changes (bill_id, old_amount, new_amount, seen_on) values (${b.id}, ${usual}, ${amt}, ${a.last_on})`;
    changed++;
    const who = b.supplier || b.service;
    const was = usual == null ? "" : ` from £${usual.toFixed(2)}`;
    await send(accountId, await hostsOf(accountId), {
      kind: "bill_amount", title: `${who} ${usual == null ? "amount set" : x > usual ? "went up" : "went down"}`,
      body: `${b.service} for ${b.place} changed${was} to £${amt.toFixed(2)}, seen in your last two bank payments. Bills now expects the new amount; you can undo it there.`,
      url: "/bills",
    }).catch(() => {});
  }
  return changed;
}

/** The latest automatic amount change for each bill in the last 60 days, for Bills to show (with undo). */
export async function amountChanges(accountId: string) {
  const t = await bankDb(accountId);
  const rows = await t<{ id: string; bill_id: string; old_amount: string | null; new_amount: string; seen_on: string | null; undone: boolean }[]>`
    select distinct on (bill_id) id::text, bill_id::text, old_amount, new_amount, to_char(seen_on, 'YYYY-MM-DD') as seen_on, undone from bill_amount_changes
    where created_at > now() - interval '60 days' order by bill_id, created_at desc`;
  const out: Record<string, { id: string; from: number | null; to: number; seen_on: string | null }> = {};
  for (const r of rows) if (!r.undone) out[r.bill_id] = { id: r.id, from: r.old_amount == null ? null : Number(r.old_amount), to: Number(r.new_amount), seen_on: r.seen_on };
  return out;
}

/** Puts a bill's usual amount back to what it was before an automatic change. */
export async function undoAmountChange(accountId: string, billId: string, changeId: string) {
  const t = await bankDb(accountId);
  const [c] = await t<{ old_amount: string | null }[]>`update bill_amount_changes set undone = true where id = ${changeId} and bill_id = ${billId} and not undone returning old_amount`;
  if (!c) throw new HttpError(404, "That change has already been undone.");
  await t`update bill_accounts set amount = ${c.old_amount}, amount_edited_at = now() where id = ${billId}`;
}

/** How each bill was matched to this month's payment (name, payee, amount or ai), for Bills to show. */
export async function matchedBy(accountId: string, month: string) {
  const t = await bankDb(accountId);
  const rows = await t<{ bill_id: string; matched_by: string }[]>`
    select distinct on (bill_id) bill_id::text, matched_by from bank_transactions where bill_id is not null and period = ${month} and matched_by <> '' order by bill_id, booked_on desc`;
  return Object.fromEntries(rows.map((r) => [r.bill_id, r.matched_by]));
}

/* ---------- which account pays which bill ---------- */

export type BankAccountOpt = { uid: string; label: string; bank: string };
/** The connected bank accounts (for "Paid from"), and for this month which account each bill was actually paid from. */
export async function billBankInfo(accountId: string, month: string) {
  const t = await bankDb(accountId);
  const conns = await t<{ bank: string; accounts: Connection["accounts"] }[]>`select bank, accounts from bank_connections order by created_at`;
  const accounts: BankAccountOpt[] = conns.flatMap((c) => c.accounts.map((a) => ({
    uid: a.uid, bank: c.bank, label: `${c.bank}${a.name && a.name !== c.bank ? ` · ${a.name}` : ""}${a.number ? ` ••${a.number}` : ""}`,
  })));
  const byUid = new Map(accounts.map((a) => [a.uid, a.label]));
  const rows = await t<{ bill_id: string; account_uid: string; booked_on: string | null; state: string }[]>`
    select distinct on (bill_id) bill_id::text, account_uid, to_char(booked_on, 'YYYY-MM-DD') as booked_on, state from bank_transactions
    where bill_id is not null and period = ${month} and amount < 0 order by bill_id, booked_on desc nulls last`;
  const paidFrom: Record<string, { label: string; booked_on: string | null; declined: boolean }> = {};
  for (const r of rows) paidFrom[r.bill_id] = { label: byUid.get(r.account_uid) ?? "A bank account no longer connected", booked_on: r.booked_on, declined: r.state === "declined" };
  // The day of the month each bill's payment usually leaves the account (from the last few payments), for the calendar.
  const hist = await t<{ bill_id: string; days: number[] }[]>`
    select bill_id::text, array_agg(extract(day from booked_on)::int order by booked_on desc) as days from bank_transactions
    where bill_id is not null and amount < 0 and state = 'booked' and booked_on > now() - interval '200 days' group by bill_id`;
  const usualDay: Record<string, number> = {};
  for (const h of hist) usualDay[h.bill_id] = median(h.days.slice(0, 4));
  // The supplier's web address as the bank reported it, for its logo.
  const brands = await t<{ bill_id: string; brand_domain: string }[]>`
    select distinct on (bill_id) bill_id::text, brand_domain from bank_transactions where bill_id is not null and brand_domain <> '' order by bill_id, booked_on desc nulls last`;
  const brand: Record<string, string> = {};
  for (const b of brands) brand[b.bill_id] = b.brand_domain;
  return { accounts, paidFrom, usualDay, brand, suggestions: await ddSuggestions(accountId) };
}

/* ---------- reminders and the cron ---------- */

async function remind(accountId: string, id: string, expired: boolean) {
  const t = await bankDb(accountId);
  const [c] = await t<{ bank: string }[]>`update bank_connections set reminded_at = now() where id = ${id} and reminded_at is null returning bank`;
  if (!c) return;
  await send(accountId, await hostsOf(accountId), {
    kind: "bank_reconnect", title: expired ? `Reconnect ${c.bank}` : `${c.bank} needs reconnecting soon`,
    body: expired ? "The bank connection has expired, so bills won't be marked paid automatically until you reconnect it."
      : "Banks ask you to confirm access every 90 days. Reconnect it in Bills so payments keep being checked.",
    url: "/bills?bank=1",
  });
}

/** Run by the cron: reads each connected bank about every 6 hours (banks allow 4 reads a day without the host). */
export async function syncBanks(accountId: string) {
  if (!bankReady() && !enduteReady()) return 0;
  const t = await bankDb(accountId);
  const due = (await t<{ id: string; valid_until: Date | null; provider: string }[]>`
    select id, valid_until, provider from bank_connections where status = 'active' and (last_sync is null or last_sync < now() - interval '6 hours')`)
    .filter((c) => (c.provider === "endute" ? enduteReady() : bankReady()));
  let n = 0;
  for (const c of due) {
    if (c.valid_until && +c.valid_until - Date.now() < 7 * 86400_000) await remind(accountId, c.id, false);
    try { await syncConnection(accountId, c.id); n++; } catch (e) { if (!(e instanceof BankError || e instanceof HttpError)) console.error("bank sync failed", e); }
  }
  return n;
}

/* ---------- Bills → Bank: every payment out, what it paid, and why a bill isn't green yet ---------- */

export type ActivityTx = {
  id: string; booked_on: string | null; amount: number; payee: string; reference: string; account: string; declined: boolean;
  bill_id: string | null; how: string; dismissed: boolean; suggest: string | null;
};
export type Waiting = { bill_id: string; amount: number | null; reason: string; suggest: string | null };

const nameOf = (b: { supplier: string; service: string; place: string }) => `${b.supplier || b.service}${b.place ? ` · ${b.place}` : ""}`;
const money = (n: number) => `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shortDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * The month's payments out of the connected accounts (kept for 60 days), each with the bill it paid or a likely bill,
 * and for every bill still not paid this month, a plain reason why it hasn't turned green.
 */
export async function bankActivity(accountId: string, month: string) {
  const t = await bankDb(accountId);
  const start = `${month}-01`;
  const conns = await t<{ bank: string; accounts: Connection["accounts"] }[]>`select bank, accounts from bank_connections`;
  const label = new Map(conns.flatMap((c) => c.accounts.map((a) => [a.uid, `${c.bank}${a.number ? ` ••${a.number}` : ""}`] as const)));
  const rows = await t<{ id: string; booked_on: string | null; amount: string; counterparty: string; description: string; account_uid: string; state: string; bill_id: string | null; matched_by: string; dismissed: boolean }[]>`
    select id::text, to_char(booked_on, 'YYYY-MM-DD') as booked_on, amount, counterparty, description, account_uid, state, bill_id::text, matched_by, dismissed
    from bank_transactions where amount < 0 and booked_on >= ${start}::date and booked_on < (${start}::date + interval '1 month')
    order by booked_on desc, created_at desc limit 400`;
  const bills = await t<(Omit<MatchBill, "payees"> & { place: string })[]>`
    select id::text, supplier, account_ref, service, place, frequency, to_char(first_due, 'YYYY-MM-DD') as first_due, created_at, amount, bank_account from bill_accounts where active`;
  const payees = await t<{ bill_id: string; payee_key: string }[]>`select bill_id::text, payee_key from bill_payees`;
  const all: MatchBill[] = bills.map((b) => ({ ...b, payees: payees.filter((p) => p.bill_id === b.id).map((p) => p.payee_key) }));
  const periods = await t<{ account_id: string; status: string }[]>`select account_id::text, status from bill_periods where period = ${start}`;
  const statusOf = new Map(periods.map((p) => [p.account_id, p.status]));
  const due = all.filter((b) => dueIn(b, start));
  const open = due.filter((b) => (statusOf.get(b.id) ?? "unpaid") === "unpaid");

  // A likely bill for a payment no bill has claimed: named in it, or within 3% of an unpaid bill's amount around its due date.
  const likely = (x: (typeof rows)[number]) => {
    const pay = Math.abs(Number(x.amount));
    const cands = open.filter((b) => !b.bank_account || b.bank_account === x.account_uid).map((b) => {
      const s = score(b, { counterparty: x.counterparty, description: x.description, amount: x.amount });
      const usual = Number(b.amount);
      const diff = usual > 0 ? Math.abs(pay - usual) / usual : 1;
      const gap = x.booked_on ? gapTo(b, start, x.booked_on) : 99;
      return { b, s, diff, gap };
    }).filter((c) => c.gap <= 15 && (c.s > 0 || c.diff <= 0.03)).sort((p, q) => q.s - p.s || p.diff - q.diff || p.gap - q.gap);
    return cands[0]?.b.id ?? null;
  };
  const txs: ActivityTx[] = rows.filter((x) => x.booked_on && x.booked_on >= start).map((x) => ({
    id: x.id, booked_on: x.booked_on, amount: Math.abs(Number(x.amount)), payee: x.counterparty, reference: x.description,
    account: label.get(x.account_uid) ?? "", declined: x.state === "declined", bill_id: x.bill_id, how: x.matched_by, dismissed: x.dismissed,
    suggest: !x.bill_id && !x.dismissed && x.state === "booked" ? likely(x) : null,
  }));

  const waiting: Waiting[] = open.map((b) => {
    const usual = b.amount == null ? null : Number(b.amount);
    // The best payment suggested for this bill: named in it first, then the closest amount.
    const usualN = usual ?? 0;
    const sugg = txs.filter((x) => x.suggest === b.id).sort((p, q) =>
      score(b, { counterparty: q.payee, description: q.reference, amount: -q.amount }) - score(b, { counterparty: p.payee, description: p.reference, amount: -p.amount })
      || Math.abs(p.amount - usualN) - Math.abs(q.amount - usualN))[0];
    let reason: string;
    if (sugg) reason = `Looks like the ${money(sugg.amount)} payment to ${sugg.payee || "someone"} on ${shortDay(sugg.booked_on!)}. Confirm it and we'll match it automatically next time.`;
    else if (usual == null) reason = "No usual amount set, so we can't recognise the payment. Add the amount to this bill.";
    else {
      const near = txs.filter((x) => !x.bill_id && !x.declined && Math.abs(x.amount - usual) <= usual * 0.3).sort((p, q) => Math.abs(p.amount - usual) - Math.abs(q.amount - usual))[0];
      reason = near
        ? `No payment of ${money(usual)} yet. The closest is ${money(near.amount)} to ${near.payee || "someone"} on ${shortDay(near.booked_on!)}. If that's it, match it below.`
        : `No payment of about ${money(usual)} has left your connected accounts this month yet.`;
      if (!b.first_due && isRent(b)) reason += " Tip: add the day rent is due so we know when to look.";
    }
    return { bill_id: b.id, amount: usual, reason, suggest: sugg?.id ?? null };
  });
  const paidN = due.filter((b) => statusOf.get(b.id) === "paid").length;
  const rentDue = due.filter(isRent);
  return {
    txs, waiting,
    summary: {
      out: txs.filter((x) => !x.declined).reduce((n, x) => n + x.amount, 0),
      to_bills: txs.filter((x) => x.bill_id && !x.declined).reduce((n, x) => n + x.amount, 0),
      bills_paid: paidN, bills_due: due.length,
      rent_paid: rentDue.filter((b) => statusOf.get(b.id) === "paid").length, rent_due: rentDue.length,
      unmatched: txs.filter((x) => !x.bill_id && !x.dismissed && !x.declined).length,
    },
    names: Object.fromEntries(all.map((b) => [b.id, nameOf(b)])),
  };
}

/** The host says this payment paid this bill: marks that month paid and remembers the payee, so it's automatic next time. */
export async function linkPayment(accountId: string, txId: string, billId: string) {
  const t = await bankDb(accountId);
  const [x] = await t<Tx[]>`select id::text, to_char(booked_on, 'YYYY-MM-DD') as booked_on, amount, counterparty, description, state, account_uid, candidate from bank_transactions where id = ${txId} and amount < 0`;
  if (!x || !x.booked_on) throw new HttpError(404, "That payment isn't available any more.");
  const [row] = await t<Omit<MatchBill, "payees">[]>`
    select id::text, supplier, account_ref, service, place, frequency, to_char(first_due, 'YYYY-MM-DD') as first_due, created_at, amount, bank_account from bill_accounts where id = ${billId} and active`;
  if (!row) throw new HttpError(404, "That bill isn't tracked any more.");
  const b: MatchBill = { ...row, payees: [] };
  // The month it paid: the closest due date to the payment, within a month either side.
  let best: { period: string; gap: number } | null = null;
  for (const by of [-1, 0, 1]) {
    const period = addMonths(x.booked_on.slice(0, 7), by);
    if (!dueIn(b, period)) continue;
    const gap = gapTo(b, period, x.booked_on) === 99 && !b.first_due ? 50 + Math.abs(by) : gapTo(b, period, x.booked_on);
    if (!best || gap < best.gap) best = { period, gap };
  }
  const period = best?.period ?? addMonths(x.booked_on.slice(0, 7), 0);
  await t`update bank_transactions set dismissed = false where id = ${x.id}`;
  // A month the host already marked by hand is left alone; the payment is still linked to it.
  const done = await markPaid(t, b, x, period, `You matched this to a ${money(Math.abs(Number(x.amount)))} payment to ${x.counterparty || "the supplier"} on ${x.booked_on}.`, "host");
  const key = squash(x.counterparty).slice(0, 80);
  if (key.length >= 3) await t`insert into bill_payees (bill_id, payee_key, payee, source) values (${b.id}, ${key}, ${x.counterparty.slice(0, 120)}, 'host') on conflict do nothing`;
  return { period, marked: done };
}

/** Undo a match (automatic or the host's): the month goes back to not paid, and this payee isn't used for the bill again. */
export async function unlinkPayment(accountId: string, txId: string) {
  const t = await bankDb(accountId);
  const [x] = await t<{ bill_id: string | null; period: string | null; counterparty: string }[]>`
    select bill_id::text, to_char(period, 'YYYY-MM-DD') as period, counterparty from bank_transactions where id = ${txId}`;
  if (!x?.bill_id) return;
  if (x.period) await t`update bill_periods set status = 'unpaid', paid_on = null, note = '', updated_by = 'Bank', updated_at = now()
    where account_id = ${x.bill_id} and period = ${x.period} and source = 'bank'`;
  await t`delete from bill_payees where bill_id = ${x.bill_id} and payee_key = ${squash(x.counterparty).slice(0, 80)}`;
  await t`update bank_transactions set bill_id = null, period = null, matched_by = '', candidate = true, dismissed = true where id = ${txId}`;
}

/** "Not a bill": never matched automatically. Undo puts it back. */
export async function dismissPayment(accountId: string, txId: string, on: boolean) {
  const t = await bankDb(accountId);
  await t`update bank_transactions set dismissed = ${on} where id = ${txId} and bill_id is null`;
}
