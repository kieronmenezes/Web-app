import { createHmac, createPrivateKey, randomBytes, sign as rsaSign, timingSafeEqual } from "crypto";
import { encrypt, decrypt } from "./crypto";
import { HttpError } from "./errors";
import { mainOrigin } from "./domains";
import { billsDb, dueIn } from "./bills";
import { hostsOf, send } from "./notifications";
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

type BillKey = { supplier: string; account_ref: string; service: string; amount: string | null };
const activeBills = (t: Sql) => t<BillKey[]>`select supplier, account_ref, service, amount from bill_accounts where active`;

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
  if (!bills.some((b) => score(b, { counterparty: party, description, amount }) > 0)) {
    // Not one of the host's bills, so the payment itself is never stored. A direct debit is still noted by payee alone,
    // so Bills can suggest adding it.
    if (out && state === "booked" && party && date && isDirectDebit(x, description)) await noteDirectDebit(t, party, Math.abs(n), date.slice(0, 10), `${connectionId}|${uid}|${x.entry_reference || x.transaction_id || date}`, brand);
    return 0;
  }
  const key = x.entry_reference || x.transaction_id || `${date}|${amount}|${party}|${description}`.slice(0, 300);
  const r = await t`insert into bank_transactions (connection_id, account_uid, tx_key, booked_on, amount, currency, counterparty, description, state, brand_domain)
    values (${connectionId}, ${uid}, ${key.slice(0, 300)}, ${date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null}, ${amount},
      ${x.transaction_amount?.currency || "GBP"}, ${party.slice(0, 200)}, ${description.slice(0, 500)}, ${state}, ${brand})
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
const RENT = /\brent(s|al)?\b/i;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** How sure we are that this payment is for this bill: 0 means not at all. */
export function score(bill: { supplier: string; account_ref: string; service: string; amount?: string | number | null }, tx: { counterparty: string; description: string; amount?: string | number | null }) {
  const hay = `${tx.counterparty} ${tx.description}`;
  const flat = squash(hay);
  let s = 0;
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
    // Rent often goes to a person or an agent by standing order: match on "rent" in the payment, or on the exact usual amount.
    const usual = bill.amount == null || bill.amount === "" ? null : Number(bill.amount);
    const paid = tx.amount == null ? null : Math.abs(Number(tx.amount));
    const close = (pct: number) => usual != null && paid != null && Number.isFinite(paid) && Math.abs(paid - usual) <= usual * pct;
    if (RENT.test(hay) && (usual == null || paid == null || close(0.15))) s += 1;
    else if (usual != null && usual >= 100 && close(0.005)) s += 1;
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
  const bills = await t<{ id: string; supplier: string; account_ref: string; service: string; place: string; frequency: string; first_due: string | null; created_at: Date; amount: string | null; bank_account: string }[]>`
    select id, supplier, account_ref, service, place, frequency, to_char(first_due, 'YYYY-MM-DD') as first_due, created_at, amount, bank_account from bill_accounts where active`;
  if (!bills.length) return 0;
  const txs = await t<{ id: string; booked_on: string; amount: string; counterparty: string; description: string; state: string; account_uid: string }[]>`
    select id, to_char(booked_on, 'YYYY-MM-DD') as booked_on, amount, counterparty, description, state, account_uid from bank_transactions
    where bill_id is null and booked_on is not null and booked_on > now() - interval '120 days' order by booked_on`;
  let marked = 0;
  for (const x of txs) {
    const amount = Number(x.amount);
    const named = bills.map((b) => ({ b, s: score(b, x) })).filter((c) => c.s > 0);
    if (!named.length) { await t`delete from bank_transactions where id = ${x.id}`; continue; } // no longer matches any bill
    // A bill set to be paid from one account only counts payments out of that account.
    const cands = named.filter((c) => !c.b.bank_account || c.b.bank_account === x.account_uid);
    if (!cands.length) continue;
    // Prefer the strongest name match, then the closest usual amount.
    cands.sort((p, q) => q.s - p.s || Math.abs(Math.abs(amount) - Number(p.b.amount ?? Math.abs(amount))) - Math.abs(Math.abs(amount) - Number(q.b.amount ?? Math.abs(amount))));
    const b = cands[0].b;
    if (amount < 0) {
      let best: { period: string; gap: number } | null = null;
      for (const by of [-1, 0, 1]) {
        const period = addMonths(x.booked_on.slice(0, 7), by);
        const due = dueIn(b, period);
        if (!due) continue;
        const gap = daysBetween(due, x.booked_on);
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
      const note = `Matched to a bank payment to ${x.counterparty || "the supplier"} on ${x.booked_on}.`;
      const [done] = await t<{ id: string }[]>`
        insert into bill_periods (account_id, period, status, amount, note, paid_on, updated_by, source)
        values (${b.id}, ${best.period}, 'paid', ${pay}, ${note}, ${x.booked_on}, 'Bank', 'bank')
        on conflict (account_id, period) do update set status = 'paid', amount = excluded.amount, note = excluded.note, paid_on = excluded.paid_on,
          updated_by = 'Bank', source = 'bank', updated_at = now()
        where bill_periods.status = 'unpaid' or (bill_periods.status = 'problem' and bill_periods.source = 'bank')
        returning id`;
      await t`update bank_transactions set bill_id = ${b.id}, period = ${best.period} where id = ${x.id}`;
      if (done) marked++;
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
  return marked;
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
