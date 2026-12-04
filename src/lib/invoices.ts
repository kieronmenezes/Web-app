import { createHmac, timingSafeEqual } from "crypto";
import { db } from "./db";
import type { Staff } from "./auth";
import { bad, str } from "./http";
import { cleaningDb } from "./cleaning";
import { isHostSide } from "./crew-messages";
import { hostLogins } from "./crew-hosts";
import { getAccount } from "./billing";
import { hostsOf, send } from "./notifications";

/**
 * Cleaner invoices. A cleaner sets up their business details once (logo, colour, bank details), makes invoices
 * for the hosts they clean for (usually from their finished cleans), and sends them. The host sees them in the
 * Cleaning Portal and marks them paid. Money is stored in pence.
 */

const SCHEMA = `
create table if not exists invoice_profiles (
  staff_id uuid primary key,
  data jsonb not null default '{}',
  logo text,
  next_no int not null default 1,
  updated_at timestamptz not null default now()
);
create table if not exists crew_invoices (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  cleaner_id uuid not null,
  number text not null,
  status text not null default 'draft',      -- draft | sent | paid | cancelled
  issue_date date not null default current_date,
  due_date date,
  bill_to text not null default '',
  sender jsonb,                              -- business details as they were when it was sent
  items jsonb not null default '[]',
  clean_ids uuid[] not null default '{}',
  notes text not null default '',
  currency text not null default 'GBP',
  tax_rate numeric not null default 0,
  subtotal bigint not null default 0,
  tax bigint not null default 0,
  total bigint not null default 0,
  sent_at timestamptz,
  paid_at timestamptz,
  paid_note text,
  paid_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists crew_invoices_account_idx on crew_invoices(account_id, status, created_at desc);
create index if not exists crew_invoices_cleaner_idx on crew_invoices(cleaner_id, created_at desc);
-- Card payments: the cleaner's own Stripe account, and the host's card payment for an invoice.
alter table invoice_profiles add column if not exists stripe_account text;
alter table invoice_profiles add column if not exists card_ready boolean not null default false;
alter table crew_invoices add column if not exists pay_session text;
alter table crew_invoices add column if not exists pay_account text;
alter table crew_invoices add column if not exists paid_by_card boolean not null default false;
`;
let ready: Promise<unknown> | null = null;
export async function idb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

export const CURRENCIES = ["GBP", "EUR", "USD"] as const;
type Currency = (typeof CURRENCIES)[number];

export type Profile = {
  business: string; address: string; email: string; phone: string;
  payment: string;        // bank details or how to pay
  tax_label: string; tax_no: string; tax_rate: number;
  rate: number;           // usual price per clean, pence
  terms: number;          // days to pay
  prefix: string; colour: string; currency: Currency; footer: string;
  logo: string | null;    // data: URL
  next_no: number;
};
export type Line = { d: string; q: number; p: number; clean_id?: string | null };
export type Sender = Omit<Profile, "rate" | "terms" | "prefix" | "next_no" | "currency" | "tax_rate">;

/** A cleaner's logins: one per host they work for. Their business details are kept the same on all of them. */
const loginsOf = (me: Staff) => (me.links?.length ? me.links : [me.id]);

function defaults(me: Staff): Profile {
  return { business: me.name, address: "", email: me.email, phone: me.phone ?? "", payment: "", tax_label: "VAT", tax_no: "", tax_rate: 0,
    rate: 0, terms: 14, prefix: "INV-", colour: "#1f5c3a", currency: "GBP", footer: "Thank you for your business.", logo: null, next_no: 1 };
}

export async function profileOf(me: Staff): Promise<Profile> {
  const s = await idb();
  const [r] = await s<{ data: Partial<Profile>; logo: string | null; next_no: number }[]>`
    select data, logo, (select max(next_no) from invoice_profiles where staff_id = any(${loginsOf(me)})) as next_no
    from invoice_profiles where staff_id = any(${loginsOf(me)}) order by updated_at desc limit 1`;
  const p = defaults(me);
  return r ? { ...p, ...r.data, logo: r.logo, next_no: r.next_no } : p;
}

const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const num = (v: unknown, min: number, max: number, field: string) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : 0;
  if (!Number.isFinite(n) || n < min || n > max) bad(`${field} doesn't look right.`);
  return n;
};

export async function saveProfile(me: Staff, b: Record<string, unknown>) {
  const cur = await profileOf(me);
  const data = {
    business: str(b.business ?? cur.business, 120, "Business name"),
    address: str(b.address ?? cur.address, 400, "Address", false),
    email: str(b.email ?? cur.email, 160, "Email", false),
    phone: str(b.phone ?? cur.phone, 40, "Phone", false),
    payment: str(b.payment ?? cur.payment, 600, "Payment details", false),
    tax_label: str(b.tax_label ?? cur.tax_label, 20, "Tax name", false) || "VAT",
    tax_no: str(b.tax_no ?? cur.tax_no, 40, "Tax number", false),
    tax_rate: Math.round(num(b.tax_rate ?? cur.tax_rate, 0, 50, "Tax rate") * 100) / 100,
    rate: Math.round(num(b.rate ?? cur.rate, 0, 10_000_000, "Price per clean")),
    terms: Math.round(num(b.terms ?? cur.terms, 0, 120, "Days to pay")),
    prefix: str(b.prefix ?? cur.prefix, 12, "Invoice number start", false),
    colour: typeof b.colour === "string" && COLOUR.test(b.colour) ? b.colour : cur.colour,
    currency: (CURRENCIES as readonly string[]).includes(b.currency as string) ? (b.currency as Currency) : cur.currency,
    footer: str(b.footer ?? cur.footer, 300, "Footer note", false),
  };
  let logo = cur.logo;
  if (b.logo === null) logo = null;
  else if (typeof b.logo === "string") {
    if (!LOGO.test(b.logo)) bad("Your logo must be a PNG, JPEG or WebP image.");
    if (b.logo.length > 450_000) bad("That logo is too large. Try a smaller image.");
    logo = b.logo;
  }
  const next = b.next_no !== undefined ? Math.round(num(b.next_no, 1, 9_999_999, "Next invoice number")) : cur.next_no;
  const s = await idb();
  for (const id of loginsOf(me)) await s`insert into invoice_profiles (staff_id, data, logo, next_no) values (${id}, ${s.json(data)}, ${logo}, ${next})
    on conflict (staff_id) do update set data = excluded.data, logo = excluded.logo, next_no = excluded.next_no, updated_at = now()`;
  return profileOf(me);
}

/* ---------- reading ---------- */

type Row = {
  id: string; account_id: string; cleaner_id: string; number: string; status: "draft" | "sent" | "paid" | "cancelled";
  issue_date: string; due_date: string | null; bill_to: string; sender: Sender | null; items: Line[]; clean_ids: string[]; notes: string;
  currency: Currency; tax_rate: string; subtotal: string; tax: string; total: string;
  sent_at: Date | null; paid_at: Date | null; paid_note: string | null; created_at: Date;
  pay_session: string | null; pay_account: string | null; paid_by_card: boolean;
};
export type InvoiceRow = Row;
export const COLS = (s: Awaited<ReturnType<typeof idb>>) => s`id, account_id, cleaner_id, number, status, to_char(issue_date, 'YYYY-MM-DD') as issue_date, to_char(due_date, 'YYYY-MM-DD') as due_date,
  bill_to, sender, items, clean_ids, notes, currency, tax_rate, subtotal, tax, total, sent_at, paid_at, paid_note, created_at, pay_session, pay_account, paid_by_card`;

function shape(r: Row, names: { host: Map<string, string>; cleaner: Map<string, string> }, sender?: Sender) {
  return {
    id: r.id, as: r.cleaner_id, number: r.number, status: r.status, issue_date: r.issue_date, due_date: r.due_date, bill_to: r.bill_to,
    items: r.items, notes: r.notes, currency: r.currency, tax_rate: Number(r.tax_rate),
    subtotal: Number(r.subtotal), tax: Number(r.tax), total: Number(r.total),
    sent_at: r.sent_at?.toISOString() ?? null, paid_at: r.paid_at?.toISOString() ?? null, paid_note: r.paid_note,
    host: names.host.get(r.account_id) ?? "", cleaner: names.cleaner.get(r.cleaner_id) ?? "",
    overdue: r.status === "sent" && !!r.due_date && r.due_date < new Date().toISOString().slice(0, 10),
    sender: r.sender ?? sender ?? null,
    paid_by_card: r.paid_by_card,
    card: false, // filled in for the host: can this invoice be paid by card?
  };
}
export type Invoice = ReturnType<typeof shape>;

async function names(rows: Row[]) {
  const s = await db();
  const accts = [...new Set(rows.map((r) => r.account_id))], people = [...new Set(rows.map((r) => r.cleaner_id))];
  const host = new Map((accts.length ? await s<{ id: string; name: string }[]>`select id, name from accounts where id = any(${accts})` : []).map((a) => [a.id, a.name]));
  const cleaner = new Map((people.length ? await s<{ id: string; name: string }[]>`select id, name from technicians where id = any(${people})` : []).map((a) => [a.id, a.name]));
  return { host, cleaner };
}

/** Cleaners see their own invoices to every host; hosts see the ones sent to them (never drafts). */
export async function listInvoices(me: Staff) {
  const s = await idb();
  const rows = me.cleaning_only
    ? await s<Row[]>`select ${COLS(s)} from crew_invoices where cleaner_id = any(${loginsOf(me)}) order by created_at desc limit 300`
    : isHostSide(me) ? await s<Row[]>`select ${COLS(s)} from crew_invoices where account_id = ${me.account_id} and status <> 'draft' order by coalesce(sent_at, created_at) desc limit 300`
    : bad("Only cleaners and hosts can see invoices.", 403);
  if (rows.some((r) => r.status === "sent" && r.pay_session)) {
    const { confirmPending } = await import("./invoice-card");
    if (await confirmPending(rows)) return listInvoices(me);
  }
  const n = await names(rows);
  // The list doesn't need the logos.
  return rows.map((r) => { const x = shape(r, n); return { ...x, sender: null, items: undefined, business: r.sender?.business ?? null }; });
}

/** One invoice, if this person may see it. Drafts show the cleaner's current business details. */
export async function getInvoice(me: Staff, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Invoice not found.", 404);
  const s = await idb();
  const [r] = await s<Row[]>`select ${COLS(s)} from crew_invoices where id = ${id}`;
  if (!r || !canSee(me, r)) bad("Invoice not found.", 404);
  return { row: r, invoice: shape(r, await names([r]), r.sender ? undefined : senderOf(await profileOf(me))) };
}
function canSee(me: Staff, r: Row) {
  if (me.cleaning_only) return loginsOf(me).includes(r.cleaner_id);
  return isHostSide(me) && r.account_id === me.account_id && r.status !== "draft";
}
const senderOf = (p: Profile): Sender => ({ business: p.business, address: p.address, email: p.email, phone: p.phone, payment: p.payment, tax_label: p.tax_label,
  tax_no: p.tax_no, colour: p.colour, footer: p.footer, logo: p.logo });

/** Anyone with the share link can view and print an invoice (once it has been sent). */
function secret() { const k = process.env.SESSION_SECRET; if (!k) throw new Error("SESSION_SECRET is not set"); return k; }
export const shareKey = (id: string) => createHmac("sha256", secret()).update(`invoice:${id}`).digest("base64url").slice(0, 32);
export async function sharedInvoice(id: string, key: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const want = shareKey(id);
  if (key.length !== want.length || !timingSafeEqual(Buffer.from(key), Buffer.from(want))) return null;
  const s = await idb();
  const [r] = await s<Row[]>`select ${COLS(s)} from crew_invoices where id = ${id} and status in ('sent', 'paid')`;
  return r ? shape(r, await names([r])) : null;
}

/* ---------- writing (cleaner) ---------- */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

/** Checks the lines and works out the totals. */
function lines(raw: unknown, taxRate: number) {
  if (!Array.isArray(raw)) bad("Add at least one line.");
  if (raw.length > 100) bad("An invoice can have up to 100 lines.");
  const items: Line[] = raw.map((l, i) => {
    const o = (l ?? {}) as Record<string, unknown>;
    const d = str(o.d, 300, `Line ${i + 1} description`);
    const q = Math.round(num(o.q ?? 1, 0, 100_000, `Line ${i + 1} quantity`) * 100) / 100;
    const p = Math.round(num(o.p, -100_000_000, 100_000_000, `Line ${i + 1} price`));
    const clean_id = typeof o.clean_id === "string" && /^[0-9a-f-]{36}$/i.test(o.clean_id) ? o.clean_id : null;
    return { d, q, p, clean_id };
  }).filter((l) => l.d);
  if (!items.length) bad("Add at least one line.");
  const subtotal = items.reduce((n, l) => n + Math.round(l.q * l.p), 0);
  const tax = Math.round((subtotal * taxRate) / 100);
  return { items, subtotal, tax, total: subtotal + tax };
}

/** Finished cleans at this host that aren't on an invoice yet (last 6 months). */
export async function unbilledCleans(me: Staff, as: string, exceptInvoice?: string) {
  const login = await loginAt(me, as);
  if (exceptInvoice && !/^[0-9a-f-]{36}$/i.test(exceptInvoice)) exceptInvoice = undefined;
  const s = await idb();
  const billed = (await s<{ id: string }[]>`select unnest(clean_ids)::text as id from crew_invoices where cleaner_id = ${as} and status <> 'cancelled'
    and id <> ${exceptInvoice ?? "00000000-0000-0000-0000-000000000000"}`).map((r) => r.id);
  const props = new Map((await s<{ id: string; name: string }[]>`select id::text, name from properties where account_id = ${login.accountId}`).map((p) => [p.id, p.name]));
  if (!props.size) return [];
  const t = await cleaningDb(login.accountId);
  const rows = await t<{ id: string; property_id: string; day: string }[]>`select id, property_id::text, to_char(scheduled_date, 'YYYY-MM-DD') as day from cleans
    where cleaner_id = ${as} and status = 'done' and property_id::text = any(${[...props.keys()]}) and scheduled_date >= current_date - 183
    and not (id::text = any(${billed})) order by scheduled_date`;
  return rows.map((r) => ({ id: r.id, property: props.get(r.property_id) ?? "Clean", day: r.day }));
}

async function loginAt(me: Staff, as: string) {
  if (!me.cleaning_only) bad("Only cleaners can make invoices.", 403);
  const h = (await hostLogins(me)).find((x) => x.as === as);
  if (!h) bad("That host isn't one of yours.", 404);
  return h;
}

type Fields = { issue_date?: unknown; due_date?: unknown; bill_to?: unknown; items?: unknown; notes?: unknown; number?: unknown; currency?: unknown; tax_rate?: unknown };

async function fieldsFrom(me: Staff, b: Fields, p: Profile, as: string, exceptInvoice?: string) {
  const issue = typeof b.issue_date === "string" && ISO.test(b.issue_date) ? b.issue_date : ukToday();
  const due = typeof b.due_date === "string" && ISO.test(b.due_date) ? b.due_date : b.due_date === null ? null : addDays(issue, p.terms);
  const taxRate = b.tax_rate !== undefined ? Math.round(num(b.tax_rate, 0, 50, "Tax rate") * 100) / 100 : p.tax_rate;
  const t = lines(b.items, taxRate);
  // Only link cleans that really are this cleaner's, finished, and not already billed.
  const ok = new Set((await unbilledCleans(me, as, exceptInvoice)).map((c) => c.id));
  for (const l of t.items) if (l.clean_id && !ok.has(l.clean_id)) l.clean_id = null;
  const ids = [...new Set(t.items.map((l) => l.clean_id).filter((x): x is string => !!x))];
  return {
    issue, due, taxRate, ...t, ids,
    bill_to: str(b.bill_to, 400, "Bill to", false),
    notes: str(b.notes, 1000, "Notes", false),
    currency: (CURRENCIES as readonly string[]).includes(b.currency as string) ? (b.currency as Currency) : p.currency,
  };
}

export async function createInvoice(me: Staff, as: string, b: Fields) {
  const login = await loginAt(me, as);
  const p = await profileOf(me);
  const f = await fieldsFrom(me, b, p, as);
  const s = await idb();
  const number = (typeof b.number === "string" && b.number.trim() ? str(b.number, 30, "Invoice number") : `${p.prefix}${String(p.next_no).padStart(4, "0")}`);
  const billTo = f.bill_to || (await lastBillTo(as)) || login.host;
  const [r] = await s<{ id: string }[]>`insert into crew_invoices (account_id, cleaner_id, number, issue_date, due_date, bill_to, items, clean_ids, notes, currency, tax_rate, subtotal, tax, total)
    values (${login.accountId}, ${as}, ${number}, ${f.issue}, ${f.due}, ${billTo}, ${s.json(f.items)}, ${f.ids}, ${f.notes}, ${f.currency}, ${f.taxRate}, ${f.subtotal}, ${f.tax}, ${f.total})
    returning id`;
  await s`insert into invoice_profiles (staff_id, next_no) select unnest(${loginsOf(me)}::uuid[]), ${p.next_no + 1}
    on conflict (staff_id) do update set next_no = greatest(invoice_profiles.next_no, excluded.next_no)`;
  return r.id;
}
async function lastBillTo(as: string) {
  const s = await idb();
  const [r] = await s<{ bill_to: string }[]>`select bill_to from crew_invoices where cleaner_id = ${as} and bill_to <> '' order by created_at desc limit 1`;
  return r?.bill_to ?? "";
}

/** What the cleaner can do with their invoice: edit a draft, send it, take it back, cancel it, or delete a draft. */
export async function cleanerAction(me: Staff, id: string, b: Fields & { action?: unknown }) {
  const { row } = await getInvoice(me, id);
  if (!me.cleaning_only) bad("Only the cleaner can change this invoice.", 403);
  const s = await idb();
  const action = b.action ?? "save";
  if (action === "save" || action === "send") {
    if (row.status !== "draft") bad("This invoice has been sent. Take it back to make changes.", 409);
    if (b.items !== undefined) {
      const p = await profileOf(me);
      const f = await fieldsFrom(me, b, p, row.cleaner_id, id);
      const number = typeof b.number === "string" ? str(b.number, 30, "Invoice number") : row.number;
      await s`update crew_invoices set number = ${number}, issue_date = ${f.issue}, due_date = ${f.due}, bill_to = ${f.bill_to}, items = ${s.json(f.items)}, clean_ids = ${f.ids},
        notes = ${f.notes}, currency = ${f.currency}, tax_rate = ${f.taxRate}, subtotal = ${f.subtotal}, tax = ${f.tax}, total = ${f.total}, updated_at = now() where id = ${id}`;
    }
    if (action === "send") await sendInvoice(me, id);
    return;
  }
  if (action === "unsend") {
    if (row.status !== "sent") bad("Only a sent, unpaid invoice can be taken back.", 409);
    await stopCardPayment(row);
    await s`update crew_invoices set status = 'draft', sender = null, sent_at = null, pay_session = null, pay_account = null, updated_at = now() where id = ${id} and status = 'sent'`;
    return;
  }
  if (action === "cancel") {
    if (row.status !== "sent") bad("Only a sent, unpaid invoice can be cancelled.", 409);
    await stopCardPayment(row);
    await s`update crew_invoices set status = 'cancelled', clean_ids = '{}', pay_session = null, pay_account = null, updated_at = now() where id = ${id} and status = 'sent'`;
    return;
  }
  bad("Unknown action.");
}

async function sendInvoice(me: Staff, id: string) {
  const s = await idb();
  const p = await profileOf(me);
  if (!p.business.trim()) bad("Add your business name first (Invoice details).");
  const [r] = await s<{ account_id: string; number: string; total: string; currency: Currency }[]>`update crew_invoices
    set status = 'sent', sender = ${s.json(senderOf(p))}, sent_at = now(), updated_at = now() where id = ${id} and status = 'draft'
    returning account_id, number, total, currency`;
  if (!r) return;
  await send(r.account_id, await hostsOf(r.account_id), {
    kind: "invoice_received", title: `New invoice from ${p.business}`,
    body: `${r.number} for ${money(Number(r.total), r.currency)}. Open it to see the details and mark it paid.`,
    url: `/cleaning/invoices/${id}`
  });
}

export async function deleteDraft(me: Staff, id: string) {
  const { row } = await getInvoice(me, id);
  if (!me.cleaning_only || row.status !== "draft") bad("Only a draft can be deleted.", 409);
  const s = await idb();
  await s`delete from crew_invoices where id = ${id} and status = 'draft'`;
  // Deleting the newest draft gives its number back, so there's no gap.
  const p = await profileOf(me);
  if (row.number === `${p.prefix}${String(p.next_no - 1).padStart(4, "0")}`)
    await s`update invoice_profiles set next_no = ${p.next_no - 1} where staff_id = any(${loginsOf(me)}) and next_no = ${p.next_no}`;
}

/* ---------- host ---------- */

export async function hostAction(me: Staff, id: string, b: { action?: unknown; note?: unknown; date?: unknown }) {
  const { row } = await getInvoice(me, id);
  if (!isHostSide(me)) bad("Only the host can do this.", 403);
  const s = await idb();
  if (b.action === "paid") {
    if (row.status !== "sent") bad(row.status === "paid" ? "This invoice is already marked as paid." : "This invoice can't be marked as paid.", 409);
    const date = typeof b.date === "string" && ISO.test(b.date) ? b.date : null;
    const note = str(b.note, 200, "Note", false) || null;
    await stopCardPayment(row); // paid another way, so close any card payment page that's still open
    await s`update crew_invoices set status = 'paid', paid_at = ${date ? s`(${date}::date + time '12:00') at time zone 'Europe/London'` : s`now()`}, paid_note = ${note}, paid_by = ${me.id}, updated_at = now()
      where id = ${id} and status = 'sent'`;
    const host = (await getAccount(row.account_id))?.name ?? "Your host";
    await send(row.account_id, [row.cleaner_id], {
      kind: "invoice_paid", title: `${host} paid invoice ${row.number}`,
      body: `${money(Number(row.total), row.currency)} is marked as paid${note ? `: ${note}` : "."}`,
      url: `/cleaning/invoices/${id}`
    }, { textLink: "main" });
    return;
  }
  if (b.action === "unpaid") {
    if (row.status !== "paid") bad("This invoice isn't marked as paid.", 409);
    if (row.paid_by_card) bad("This invoice was paid by card, so it stays paid. If it needs a refund, ask the cleaner to refund it from their Stripe account.", 409);
    await s`update crew_invoices set status = 'sent', paid_at = null, paid_note = null, paid_by = null, updated_at = now() where id = ${id}`;
    return;
  }
  bad("Unknown action.");
}

/**
 * Closes a card payment page that's still open for this invoice, so it can't be paid twice.
 * If the card payment already went through, the invoice is marked paid and the change is refused.
 */
async function stopCardPayment(row: Row) {
  if (!row.pay_session) return;
  const { closeCardPayment } = await import("./invoice-card");
  if (await closeCardPayment(row)) bad("This invoice has just been paid by card. Refresh the page.", 409);
}

/** Invoices waiting for this host to pay (for the menu badge). */
export async function unpaidFor(me: Staff) {
  if (!isHostSide(me)) return 0;
  const s = await idb();
  return (await s<{ n: number }[]>`select count(*)::int as n from crew_invoices where account_id = ${me.account_id} and status = 'sent'`)[0].n;
}

export function money(pence: number, currency: string) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(pence / 100);
}
