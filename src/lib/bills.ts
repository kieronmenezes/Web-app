import { tenantDb } from "./tenant";
import { encrypt, decrypt } from "./crypto";
import { HttpError } from "./errors";
import { accountProperties } from "./channels";
import { answersOf, obDb } from "./onboarding";
import { hostsOf, send } from "./notifications";

/**
 * Bills portal: each property's bills (electricity, gas, water, council tax...) and, month by month, whether each one
 * has been paid. Bill providers collected during Property Onboarding are brought in automatically, with their online
 * login kept encrypted. Statuses are set by the host or the bank: paid (green), not paid (red), declined (orange, e.g. a declined
 * payment). Stored in the host's own database.
 */

const SCHEMA = `
create table if not exists bill_accounts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid,                       -- the TrustiHost property, when there is one
  place text not null default '',         -- the property's name, or the onboarding name before it's a property
  service text not null,                  -- Electricity, Gas, Water, Council tax...
  supplier text not null default '',
  account_ref text not null default '',
  payer text not null default '',         -- Host | Landlord | Included in rent | ...
  frequency text not null default 'monthly', -- monthly | quarterly | yearly | once
  amount numeric(10,2),                   -- the usual amount
  first_due date,                         -- sets the day of the month it's due (and the months, for quarterly/yearly)
  login_enc text,                         -- the supplier's online login, encrypted
  onboarding_id uuid,                     -- brought in from this onboarding's Bill providers
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (onboarding_id, service)
);
create table if not exists bill_periods (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references bill_accounts(id) on delete cascade,
  period date not null,                   -- the first day of the month the bill is due in
  status text not null default 'unpaid',  -- paid | unpaid | problem
  amount numeric(10,2),                   -- this month's amount, if different from the usual
  note text not null default '',
  paid_on date,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  notified_at timestamptz,                -- when the host was told it's overdue
  unique (account_id, period)
);
alter table bill_accounts add column if not exists bank_account text not null default ''; -- the bank account it's paid from ('' = any)
alter table bill_accounts add column if not exists amount_edited_at timestamptz; -- when the host last typed the usual amount
alter table bill_accounts add column if not exists ob_key text;          -- the onboarding row it came from, so renaming the bill doesn't duplicate it
alter table bill_accounts add column if not exists place_set boolean not null default false; -- the host moved it to another listing: onboarding leaves that alone
update bill_accounts set ob_key = service where onboarding_id is not null and ob_key is null;
alter table bill_accounts drop constraint if exists bill_accounts_onboarding_id_service_key;
create unique index if not exists bill_accounts_ob_key on bill_accounts (onboarding_id, ob_key);
`;

type Sql = Awaited<ReturnType<typeof tenantDb>>;
const ready = new WeakMap<object, Promise<void>>();
export async function billsDb(accountId: string): Promise<Sql> {
  const t = await tenantDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

export const SERVICES = ["Rent", "Mortgage", "Electricity", "Gas", "Water", "Council tax / business rates", "Broadband", "TV licence", "Insurance", "Service charge", "Cleaning", "Software", "Other"];
export const FREQUENCIES = ["monthly", "quarterly", "yearly", "once"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const STATUSES = ["paid", "unpaid", "problem"] as const;
export type Status = (typeof STATUSES)[number];

/* ---------- dates ---------- */

const pad = (n: number) => String(n).padStart(2, "0");
/** "2026-12" → the first of that month, as YYYY-MM-01. */
export function monthStart(m: string | null | undefined): string {
  if (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return `${m}-01`;
  const d = new Date();
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
}
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
const today = () => new Date().toISOString().slice(0, 10);

type Acc = { frequency: string; first_due: string | null; created_at: Date | string };
const EVERY: Record<string, number> = { monthly: 1, quarterly: 3, yearly: 12, once: 0 };
/**
 * When this bill falls due in the given month (YYYY-MM-01), or null if it isn't due that month.
 * The first due date sets the day and, for quarterly and yearly bills, the months. A bill with no due date yet is
 * treated as monthly and due by the end of each month, starting from the month it was added.
 */
export function dueIn(a: Acc, month: string): string | null {
  const [y, m] = month.split("-").map(Number);
  const start = a.first_due ?? new Date(a.created_at).toISOString().slice(0, 7) + "-01";
  const [fy, fm, fd] = start.split("-").map(Number);
  const gap = (y - fy) * 12 + (m - fm);
  if (gap < 0) return null;                       // before the bill starts
  const every = a.first_due ? EVERY[a.frequency] ?? 1 : 1;
  if (every === 0 ? gap !== 0 : gap % every !== 0) return null;
  const day = a.first_due ? Math.min(fd, daysIn(y, m)) : daysIn(y, m);
  return `${y}-${pad(m)}-${pad(day)}`;
}

/* ---------- bringing bills in from onboarding ---------- */

type Login = { login: string; password: string };
const sealLogin = (l: Partial<Login>) => (l.login?.trim() || l.password ? encrypt(JSON.stringify({ login: l.login?.trim() ?? "", password: l.password ?? "" })) : null);

/**
 * Copies every Bill providers row from Property Onboarding into the Bills portal (skipping "Not applicable"), and keeps
 * supplier, account number, who pays and the login up to date. Never touches amounts and due dates the host has set,
 * and never brings back a bill the host stopped tracking.
 */
export async function importFromOnboarding(accountId: string) {
  const t = await billsDb(accountId);
  const ot = await obDb(accountId).catch(() => null);
  if (!ot) return 0;
  const obs = await ot<{ id: string; name: string; property_id: string | null }[]>`
    select o.id, o.name, o.property_id from onboardings o join onboarding_answers a on a.onboarding_id = o.id and a.item_key = 'utilities'`.catch(() => []);
  if (!obs.length) return 0;
  const props = new Map((await accountProperties(accountId)).map((p) => [p.id, p.name]));
  let added = 0;
  for (const o of obs) {
    const ans = (await answersOf(ot, o.id)).find((a) => a.item_key === "utilities");
    const rows = (ans?.data?.rows ?? {}) as Record<string, Record<string, string>>;
    for (const [service, r] of Object.entries(rows)) {
      if (!r.supplier && !r.account) continue;
      if (r.payer === "Not applicable") continue;
      const place = (o.property_id && props.get(o.property_id)) || o.name;
      const login = sealLogin({ login: r.login, password: r.password });
      const [row] = await t<{ inserted: boolean }[]>`
        insert into bill_accounts (property_id, place, service, supplier, account_ref, payer, login_enc, onboarding_id, ob_key)
        values (${o.property_id}, ${place}, ${service}, ${r.supplier ?? ""}, ${r.account ?? ""}, ${r.payer ?? ""}, ${login}, ${o.id}, ${service})
        on conflict (onboarding_id, ob_key) do update set
          property_id = case when bill_accounts.place_set then bill_accounts.property_id else coalesce(excluded.property_id, bill_accounts.property_id) end,
          place = case when bill_accounts.place_set then bill_accounts.place else excluded.place end,
          supplier = excluded.supplier, account_ref = excluded.account_ref, payer = excluded.payer, login_enc = coalesce(excluded.login_enc, bill_accounts.login_enc)
        returning (xmax = 0) as inserted`;
      if (row?.inserted) added++;
    }
  }
  return added;
}

/* ---------- the month view ---------- */

export type BillRow = {
  id: string; property_id: string | null; place: string; service: string; supplier: string; account_ref: string; payer: string;
  frequency: Frequency; usual: number | null; first_due: string | null; from_onboarding: boolean; has_login: boolean;
  due_on: string; status: Status; overdue: boolean; amount: number | null; note: string; paid_on: string | null; updated_by: string; bank_account: string;
};

export async function monthBills(accountId: string, month: string) {
  const t = await billsDb(accountId);
  const accs = await t<{ id: string; property_id: string | null; place: string; service: string; supplier: string; account_ref: string; payer: string;
    frequency: Frequency; amount: string | null; first_due: string | null; created_at: Date; onboarding_id: string | null; has_login: boolean; bank_account: string }[]>`
    select id, property_id::text, place, service, supplier, account_ref, payer, frequency, amount, to_char(first_due, 'YYYY-MM-DD') as first_due, created_at,
      onboarding_id, login_enc is not null as has_login, bank_account
    from bill_accounts where active order by place, service`;
  const periods = await t<{ account_id: string; status: Status; amount: string | null; note: string; paid_on: string | null; updated_by: string }[]>`
    select account_id, status, amount, note, to_char(paid_on, 'YYYY-MM-DD') as paid_on, updated_by from bill_periods where period = ${month}`;
  const byAcc = new Map(periods.map((p) => [p.account_id, p]));
  const props = new Map((await accountProperties(accountId)).map((p) => [p.id, p.name]));
  const now = today();
  const bills: BillRow[] = [];
  for (const a of accs) {
    const due = dueIn(a, month);
    if (!due) continue;
    const p = byAcc.get(a.id);
    const status = p?.status ?? "unpaid";
    const usual = a.amount === null ? null : Number(a.amount);
    bills.push({
      id: a.id, property_id: a.property_id, place: (a.property_id && props.get(a.property_id)) || a.place, service: a.service, supplier: a.supplier,
      account_ref: a.account_ref, payer: a.payer, frequency: a.frequency, usual, first_due: a.first_due, from_onboarding: !!a.onboarding_id, has_login: a.has_login,
      due_on: due, status, overdue: status === "unpaid" && due < now, amount: p?.amount != null ? Number(p.amount) : usual,
      note: p?.note ?? "", paid_on: p?.paid_on ?? null, updated_by: p?.updated_by ?? "", bank_account: a.bank_account,
    });
  }
  const sum = (s: Status) => bills.filter((b) => b.status === s).reduce((n, b) => n + (b.amount ?? 0), 0);
  const count = (s: Status) => bills.filter((b) => b.status === s).length;
  return {
    bills,
    totals: {
      paid: { n: count("paid"), amount: sum("paid") }, unpaid: { n: count("unpaid"), amount: sum("unpaid") }, problem: { n: count("problem"), amount: sum("problem") },
      overdue: bills.filter((b) => b.overdue).length, all: bills.reduce((n, b) => n + (b.amount ?? 0), 0),
    },
    stopped: (await t<{ n: number }[]>`select count(*)::int as n from bill_accounts where not active`)[0].n,
  };
}

/* ---------- changes ---------- */

const money = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[£,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new HttpError(400, "Enter the amount as a number, like 85.40.");
  return Math.round(n * 100) / 100;
};
const isoDate = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function saveAccount(accountId: string, id: string | null, b: Record<string, unknown>) {
  const t = await billsDb(accountId);
  const service = txt(b.service, 60);
  const frequency = FREQUENCIES.includes(b.frequency as Frequency) ? (b.frequency as Frequency) : "monthly";
  const fields = {
    service, supplier: txt(b.supplier, 120), account_ref: txt(b.account_ref, 80), payer: txt(b.payer, 40), frequency,
    amount: money(b.amount), first_due: isoDate(b.first_due), bank_account: txt(b.bank_account, 100),
  };
  let propertyId: string | null = typeof b.property_id === "string" && /^[0-9a-f-]{36}$/i.test(b.property_id) ? b.property_id : null;
  let place = txt(b.place, 120);
  if (propertyId) {
    const p = (await accountProperties(accountId)).find((x) => x.id === propertyId);
    if (!p) throw new HttpError(400, "That property isn't on your account.");
    place = p.name;
  } else propertyId = null;
  if (!id) {
    if (!service) throw new HttpError(400, "Say what the bill is for, like Electricity.");
    if (!place) throw new HttpError(400, "Pick the property this bill is for.");
    if (fields.frequency !== "monthly" && !fields.first_due) throw new HttpError(400, "Add the next date it's due, so we know which months it falls in.");
    const login = sealLogin({ login: txt(b.login, 200), password: typeof b.password === "string" ? b.password.slice(0, 200) : "" });
    const [r] = await t<{ id: string }[]>`insert into bill_accounts (property_id, place, service, supplier, account_ref, payer, frequency, amount, first_due, login_enc, bank_account)
      values (${propertyId}, ${place}, ${fields.service}, ${fields.supplier}, ${fields.account_ref}, ${fields.payer}, ${fields.frequency}, ${fields.amount}, ${fields.first_due}, ${login}, ${fields.bank_account}) returning id`;
    return r.id;
  }
  const [cur] = await t<{ id: string }[]>`select id from bill_accounts where id = ${id}`;
  if (!cur) throw new HttpError(404, "Bill not found.");
  if (b.active === false || b.active === true) { await t`update bill_accounts set active = ${b.active} where id = ${id}`; return id; }
  if (!service) throw new HttpError(400, "Say what the bill is for, like Electricity.");
  if (fields.frequency !== "monthly" && !fields.first_due) throw new HttpError(400, "Add the next date it's due, so we know which months it falls in.");
  // Moving the bill to another listing.
  if (b.property_id !== undefined || (b.place !== undefined && !propertyId)) {
    const [was] = await t<{ property_id: string | null; place: string }[]>`select property_id::text, place from bill_accounts where id = ${id}`;
    if (propertyId ? propertyId !== was.property_id : place && place !== was.place) {
      await t`update bill_accounts set property_id = ${propertyId}, place = ${propertyId ? place : place || was.place}, place_set = true where id = ${id}`;
    }
  }
  // A usual amount the host types in themselves isn't changed back by the bank learning.
  await t`update bill_accounts set amount_edited_at = now() where id = ${id} and amount is distinct from ${fields.amount}`;
  await t`update bill_accounts set service = ${fields.service}, supplier = ${fields.supplier}, account_ref = ${fields.account_ref}, payer = ${fields.payer},
    frequency = ${fields.frequency}, amount = ${fields.amount}, first_due = ${fields.first_due} where id = ${id}`;
  if (b.bank_account !== undefined) await t`update bill_accounts set bank_account = ${fields.bank_account} where id = ${id}`;
  if (b.login !== undefined || b.password !== undefined) {
    const login = sealLogin({ login: txt(b.login, 200), password: typeof b.password === "string" ? b.password.slice(0, 200) : "" });
    await t`update bill_accounts set login_enc = ${login} where id = ${id}`;
  }
  return id;
}

/** Marks a bill paid, not paid, or a problem for one month. */
export async function setStatus(accountId: string, id: string, month: string, b: Record<string, unknown>, who: string) {
  const t = await billsDb(accountId);
  if (!STATUSES.includes(b.status as Status)) throw new HttpError(400, "Choose paid, not paid or declined.");
  const status = b.status as Status;
  const [acc] = await t<{ id: string }[]>`select id from bill_accounts where id = ${id}`;
  if (!acc) throw new HttpError(404, "Bill not found.");
  const amount = b.amount === undefined ? undefined : money(b.amount);
  const note = txt(b.note, 500);
  const paidOn = status === "paid" ? isoDate(b.paid_on) ?? today() : null;
  await t`insert into bill_periods (account_id, period, status, amount, note, paid_on, updated_by)
    values (${id}, ${month}, ${status}, ${amount ?? null}, ${note}, ${paidOn}, ${who})
    on conflict (account_id, period) do update set status = excluded.status, note = excluded.note, paid_on = excluded.paid_on,
      updated_by = excluded.updated_by, updated_at = now(), amount = ${amount === undefined ? t`bill_periods.amount` : t`excluded.amount`}`;
}

/** The supplier login, for admins who need to sign in and check. */
export async function loginOf(accountId: string, id: string): Promise<Login> {
  const t = await billsDb(accountId);
  const [a] = await t<{ login_enc: string | null }[]>`select login_enc from bill_accounts where id = ${id}`;
  if (!a) throw new HttpError(404, "Bill not found.");
  try { return a.login_enc ? JSON.parse(decrypt(a.login_enc) ?? "{}") : { login: "", password: "" }; } catch { return { login: "", password: "" }; }
}

/* ---------- reminders ---------- */

/** How many bills are past their due date and not paid (this month and last), for the menu badge. */
export async function overdueCount(accountId: string) {
  const months = [monthStart(null), prevMonth(monthStart(null))];
  let n = 0;
  for (const m of months) n += (await monthBills(accountId, m)).bills.filter((b) => b.overdue || b.status === "problem").length;
  return n;
}
function prevMonth(m: string) { const [y, mm] = m.split("-").map(Number); return mm === 1 ? `${y - 1}-12-01` : `${y}-${pad(mm - 1)}-01`; }

/** Tells the host once about each bill that's gone past its due date without being marked paid. Run by the cron. */
export async function overdueAlerts(accountId: string) {
  const t = await billsDb(accountId);
  const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from bill_accounts where active`;
  if (!n) return 0;
  let sent = 0;
  for (const month of [monthStart(null), prevMonth(monthStart(null))]) {
    const { bills } = await monthBills(accountId, month);
    for (const b of bills.filter((x) => x.overdue)) {
      const [claimed] = await t<{ id: string }[]>`
        insert into bill_periods (account_id, period, status, notified_at) values (${b.id}, ${month}, 'unpaid', now())
        on conflict (account_id, period) do update set notified_at = now() where bill_periods.notified_at is null and bill_periods.status = 'unpaid'
        returning id`;
      if (!claimed) continue;
      const due = new Date(b.due_on + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
      await send(accountId, await hostsOf(accountId), {
        kind: "bill_due", title: `Bill not paid: ${b.service} at ${b.place}`,
        body: `${b.supplier || b.service}${b.amount != null ? ` · £${b.amount.toFixed(2)}` : ""} was due ${due} and isn't marked as paid.`,
        url: `/bills?m=${month.slice(0, 7)}&b=${b.id}`,
      });
      sent++;
    }
  }
  return sent;
}
