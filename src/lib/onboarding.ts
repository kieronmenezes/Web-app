import { createHmac, timingSafeEqual } from "crypto";
import { db } from "./db";
import { tenantDb } from "./tenant";
import { HttpError } from "./errors";
import { encrypt, decrypt } from "./crypto";
import { newGuestToken, sha256, sameHash } from "./auth";
import { siteOrigin } from "./domains";
import { ITEM, ITEMS, addMonths, expiryOf, type Field, type Item, type ItemStatus, type Source } from "./onboarding-items";

/**
 * Property Onboarding: a host takes on a property from a landlord, an agent or themselves and collects everything
 * needed to run it (certificates, access, bills, meters, inventory, contacts) through a private link.
 * Everything is stored in the host's own database. Codes and passwords are encrypted. Files are kept in the database
 * and served through short-lived signed links.
 */

const SCHEMA = `
create table if not exists onboardings (
  id uuid primary key default gen_random_uuid(),
  property_id uuid,
  name text not null,
  address text not null default '',
  city text not null default '',
  postcode text not null default '',
  source text not null default 'landlord',
  contact_name text not null default '',
  contact_company text not null default '',
  contact_email text not null default '',
  contact_phone text not null default '',
  items text[] not null default '{}',
  note text not null default '',
  due_date date,
  status text not null default 'draft',      -- draft | sent | submitted | live | archived
  token_hash text,
  token_enc text,
  link_on boolean not null default true,
  sent_at timestamptz,
  opened_at timestamptz,
  landlord_at timestamptz,
  submitted_at timestamptz,
  live_at timestamptz,
  unseen boolean not null default false,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists onboarding_answers (
  onboarding_id uuid not null references onboardings(id) on delete cascade,
  item_key text not null,
  data jsonb,
  data_enc text,
  status text not null default 'todo',       -- todo | submitted | approved | changes | skipped
  host_note text not null default '',
  issued_on date,
  expires_on date,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  primary key (onboarding_id, item_key)
);
create table if not exists onboarding_files (
  id uuid primary key default gen_random_uuid(),
  onboarding_id uuid not null references onboardings(id) on delete cascade,
  item_key text not null,
  name text not null,
  mime text not null,
  size int not null,
  data bytea not null,
  uploaded_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists onboarding_files_idx on onboarding_files(onboarding_id, item_key);
create table if not exists onboarding_events (
  id bigserial primary key,
  onboarding_id uuid not null references onboardings(id) on delete cascade,
  who text not null,
  text text not null,
  at timestamptz not null default now()
);
create index if not exists onboarding_events_idx on onboarding_events(onboarding_id, at desc);
`;

type Sql = Awaited<ReturnType<typeof tenantDb>>;
const ready = new WeakMap<object, Promise<void>>();
export async function obDb(accountId: string): Promise<Sql> {
  const t = await tenantDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

/** The shared directory maps a landlord link to the host's database. */
let linksReady: Promise<unknown> | null = null;
async function links() {
  const s = await db();
  linksReady ??= s.unsafe(`create table if not exists onboard_links (id uuid primary key, account_id uuid not null, created_at timestamptz not null default now())`)
    .catch((e) => { linksReady = null; throw e; });
  await linksReady;
  return s;
}

export type Onboarding = {
  id: string; property_id: string | null; name: string; address: string; city: string; postcode: string; source: Source;
  contact_name: string; contact_company: string; contact_email: string; contact_phone: string; items: string[]; note: string;
  due_date: string | null; status: string; token_hash: string | null; token_enc: string | null; link_on: boolean;
  sent_at: Date | null; opened_at: Date | null; landlord_at: Date | null; submitted_at: Date | null; live_at: Date | null;
  unseen: boolean; created_by: string; created_at: Date; updated_at: Date;
};
export type Answer = { item_key: string; data: Record<string, unknown>; status: ItemStatus; host_note: string; issued_on: string | null; expires_on: string | null; updated_by: string; updated_at: Date };
export type FileRow = { id: string; item_key: string; name: string; mime: string; size: number; uploaded_by: string; created_at: Date };

export async function getOnboarding(t: Sql, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "Onboarding not found.");
  const [o] = await t<Onboarding[]>`select *, to_char(due_date, 'YYYY-MM-DD') as due_date from onboardings where id = ${id}`;
  if (!o) throw new HttpError(404, "Onboarding not found.");
  return o;
}

export async function answersOf(t: Sql, id: string): Promise<Answer[]> {
  const rows = await t<(Answer & { data_enc: string | null })[]>`
    select item_key, data, data_enc, status, host_note, to_char(issued_on, 'YYYY-MM-DD') as issued_on, to_char(expires_on, 'YYYY-MM-DD') as expires_on, updated_by, updated_at
    from onboarding_answers where onboarding_id = ${id}`;
  return rows.map(({ data_enc, ...r }) => ({ ...r, data: data_enc ? safeJson(decrypt(data_enc)) : (r.data ?? {}) }));
}
const ukDate = (iso: string | null | undefined) => iso ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
const safeJson = (s: string | null) => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };

export async function filesOf(t: Sql, id: string): Promise<FileRow[]> {
  return t<FileRow[]>`select id, item_key, name, mime, size, uploaded_by, created_at from onboarding_files where onboarding_id = ${id} order by created_at`;
}

export async function logEvent(t: Sql, id: string, who: string, text: string) {
  await t`insert into onboarding_events (onboarding_id, who, text) values (${id}, ${who.slice(0, 120)}, ${text.slice(0, 300)})`;
}

/* ---------------- landlord links ---------------- */

async function subdomainOf(accountId: string) {
  const s = await db();
  const [a] = await s<{ name: string; subdomain: string | null }[]>`select name, subdomain from accounts where id = ${accountId}`;
  return a ?? { name: "TrustiHost", subdomain: null };
}

/** Makes (or replaces) the private link. The old link stops working. */
export async function newLink(accountId: string, t: Sql, id: string) {
  const { token, hash } = newGuestToken();
  await t`update onboardings set token_hash = ${hash}, token_enc = ${encrypt(token)}, link_on = true, updated_at = now() where id = ${id}`;
  const s = await links();
  await s`insert into onboard_links (id, account_id) values (${id}, ${accountId}) on conflict (id) do nothing`;
  return linkFor(accountId, id, token);
}
export async function linkFor(accountId: string, id: string, token: string) {
  const a = await subdomainOf(accountId);
  return `${siteOrigin(a.subdomain)}/onboard/${id}#k=${token}`;
}
/** The current link, for the host to copy again. */
export async function currentLink(accountId: string, o: Onboarding) {
  const token = o.link_on ? decrypt(o.token_enc) : null;
  return token ? linkFor(accountId, o.id, token) : null;
}

/** Opens an onboarding from the landlord's link. */
export async function landlordAccess(id: string, token: string | null) {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !token) throw new HttpError(404, "This link isn't valid. Ask for a new one.");
  const s = await links();
  const [l] = await s<{ account_id: string }[]>`select account_id from onboard_links where id = ${id}`;
  if (!l) throw new HttpError(404, "This link isn't valid. Ask for a new one.");
  const t = await obDb(l.account_id);
  const o = await getOnboarding(t, id).catch(() => null);
  if (!o || !o.token_hash || !sameHash(o.token_hash, sha256(token))) throw new HttpError(404, "This link isn't valid. Ask for a new one.");
  if (!o.link_on || o.status === "archived") throw new HttpError(410, "This link has been switched off. Ask the host for a new one.");
  const host = await subdomainOf(l.account_id);
  return { accountId: l.account_id, t, o, host: host.name };
}

/* ---------------- files ---------------- */

const fileSecret = () => {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
};
const fileSig = (accountId: string, fileId: string, exp: number) => createHmac("sha256", fileSecret()).update(`obfile:${accountId}:${fileId}:${exp}`).digest("base64url").slice(0, 32);
/** A link to a file that works for 2 hours. */
export function fileUrl(accountId: string, fileId: string) {
  const exp = Math.floor(Date.now() / 1000) + 7200;
  return `/api/onboarding/files/${fileId}?a=${accountId}&e=${exp}&sig=${fileSig(accountId, fileId, exp)}`;
}
export function fileSigOk(accountId: string, fileId: string, exp: number, sig: string) {
  if (!exp || exp < Date.now() / 1000) return false;
  const want = fileSig(accountId, fileId, exp);
  return sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
export const filesFor = (accountId: string, files: FileRow[]) => files.map((f) => ({ ...f, url: fileUrl(accountId, f.id) }));

const MAX_FILE = 4 * 1024 * 1024;
const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
export async function addFiles(t: Sql, o: Onboarding, itemKey: string, form: FormData, who: string) {
  if (!ITEM[itemKey]?.files) throw new HttpError(400, "That item doesn't take files.");
  const files = form.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (!files.length) throw new HttpError(400, "Choose a file to upload.");
  const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from onboarding_files where onboarding_id = ${o.id} and item_key = ${itemKey}`;
  if (n + files.length > 30) throw new HttpError(400, "That's the most files for one item. Remove some first.");
  const added: string[] = [];
  for (const f of files) {
    if (!FILE_TYPES.includes(f.type)) throw new HttpError(400, "Upload a PDF or a photo (JPEG, PNG, WebP or HEIC).");
    if (f.size > MAX_FILE) throw new HttpError(400, `"${f.name}" is over 4 MB. Try a smaller scan, or take a photo of each page instead.`);
    const name = (f.name || "file").replace(/[^\w.\- ()]+/g, "_").slice(0, 120);
    const [r] = await t<{ id: string }[]>`insert into onboarding_files (onboarding_id, item_key, name, mime, size, data, uploaded_by)
      values (${o.id}, ${itemKey}, ${name}, ${f.type}, ${f.size}, ${Buffer.from(await f.arrayBuffer())}, ${who}) returning id`;
    added.push(r.id);
  }
  await logEvent(t, o.id, who, `Added ${files.length === 1 ? "a file" : files.length + " files"} to ${ITEM[itemKey].title}`);
  return added;
}

/* ---------------- answers ---------------- */

function clean(v: unknown, f: Field): string {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  const max = f.type === "long" ? 4000 : 300;
  if (s.length > max) throw new HttpError(400, `${f.label} is too long.`);
  if (!s) return "";
  if (f.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, `${f.label}: use a full date.`);
  if (f.type === "number" && !/^\d{1,4}(\.\d)?$/.test(s)) throw new HttpError(400, `${f.label} should be a number.`);
  if ((f.type === "select" || f.type === "yesno") && f.options && !f.options.includes(s)) throw new HttpError(400, `${f.label}: pick one of the options.`);
  return s;
}
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Keeps only the fields the checklist knows about, checked and trimmed. */
export function cleanData(item: Item, input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const f of item.fields ?? []) { const v = clean(input[f.key], f); if (v) out[f.key] = v; }
  if (item.rows) {
    const rows: Record<string, Record<string, string>> = {};
    const raw = (input.rows ?? {}) as Record<string, Record<string, unknown>>;
    for (const r of item.rows.rows) {
      const row: Record<string, string> = {};
      for (const f of item.rows.fields) { const v = clean(raw?.[r]?.[f.key], { ...f, label: `${r}: ${f.label}` }); if (v) row[f.key] = v; }
      if (Object.keys(row).length) rows[r] = row;
    }
    if (Object.keys(rows).length) out.rows = rows;
  }
  return out;
}

/** Whether an item has what it needs to count as provided. */
export function complete(item: Item, data: Record<string, unknown>, nFiles: number, skipped: boolean, issued: string | null) {
  if (skipped) return true;
  if (item.files === "required" && nFiles === 0) return false;
  if (item.kind === "cert") return !!issued || nFiles > 0 || Object.keys(data).length > 0;
  if (item.kind === "files") return nFiles > 0;
  return Object.keys(data).length > 0 || nFiles > 0;
}

/**
 * Saves one checklist item. By the landlord: it becomes "ready to review" once complete.
 * By the host: their changes are approved straight away unless they say otherwise.
 */
export async function saveAnswer(t: Sql, o: Onboarding, key: string, body: Record<string, unknown>, by: { who: string; host: boolean }) {
  const item = ITEM[key];
  if (!item || !o.items.includes(key)) throw new HttpError(404, "That item isn't on this checklist.");
  const skipped = !!body.skipped && !!item.canSkip;
  const data = skipped ? {} : cleanData(item, (body.data ?? {}) as Record<string, unknown>);
  let issued = !skipped && isDate(body.issued_on) ? body.issued_on : null;
  let expires = !skipped && isDate(body.expires_on) ? body.expires_on : null;
  if (item.kind !== "cert") issued = expires = null;
  if (issued && !expires && item.validMonths) expires = addMonths(issued, item.validMonths);
  if (issued && expires && expires < issued) throw new HttpError(400, "The expiry date is before the issue date.");
  const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from onboarding_files where onboarding_id = ${o.id} and item_key = ${key}`;
  const done = complete(item, data, n, skipped, issued);
  const status: ItemStatus = skipped ? "skipped" : !done ? "todo" : by.host ? (body.status === "submitted" ? "submitted" : "approved") : "submitted";
  const sensitive = item.sensitive && Object.keys(data).length ? encrypt(JSON.stringify(data)) : null;
  await t`insert into onboarding_answers (onboarding_id, item_key, data, data_enc, status, host_note, issued_on, expires_on, updated_by, updated_at)
    values (${o.id}, ${key}, ${sensitive ? null : t.json(data as never)}, ${sensitive}, ${status}, '', ${issued}, ${expires}, ${by.who}, now())
    on conflict (onboarding_id, item_key) do update set data = excluded.data, data_enc = excluded.data_enc, status = excluded.status,
      host_note = case when excluded.status in ('submitted','approved','skipped') then '' else onboarding_answers.host_note end,
      issued_on = excluded.issued_on, expires_on = excluded.expires_on, updated_by = excluded.updated_by, updated_at = now()`;
  if (by.host) await t`update onboardings set updated_at = now() where id = ${o.id}`;
  else await t`update onboardings set landlord_at = now(), unseen = true, updated_at = now(), status = case when status in ('draft','sent') then 'sent' else status end where id = ${o.id}`;
  await logEvent(t, o.id, by.who, `${skipped ? "Marked as not applying" : done ? "Provided" : "Started"}: ${item.title}`);
  return status;
}

/* ---------------- progress & compliance ---------------- */

export type Check = { key: string; title: string; state: "missing" | "review" | "ok" | "soon" | "expired" | "na" | "problem"; expires: string | null; note?: string };

export function summarise(o: Pick<Onboarding, "items" | "status" | "sent_at" | "opened_at" | "landlord_at" | "submitted_at" | "source">, answers: Answer[], files: Pick<FileRow, "item_key">[]) {
  const by = new Map(answers.map((a) => [a.item_key, a]));
  const nf = new Map<string, number>();
  for (const f of files) nf.set(f.item_key, (nf.get(f.item_key) ?? 0) + 1);
  const items = ITEMS.filter((i) => o.items.includes(i.key));
  let provided = 0, approved = 0, review = 0, changes = 0;
  const checks: Check[] = [];
  for (const i of items) {
    const a = by.get(i.key);
    const st: ItemStatus = a?.status ?? "todo";
    if (st !== "todo") provided++;
    if (st === "approved" || st === "skipped") approved++;
    if (st === "submitted") review++;
    if (st === "changes") changes++;
    if (!i.compliance) continue;
    const exp = expiryOf(a?.expires_on);
    let state: Check["state"] = st === "skipped" ? "na" : st === "todo" || st === "changes" ? "missing" : exp === "expired" ? "expired" : st === "submitted" ? "review" : exp === "soon" ? "soon" : "ok";
    let note: string | undefined;
    const d = a?.data ?? {};
    if (state !== "missing" && state !== "na") {
      if (i.key === "epc" && (d.rating === "F" || d.rating === "G")) { state = "problem"; note = `Rated ${d.rating}: homes rated F or G can't be let in England and Wales.`; }
      if (i.key === "eicr" && d.result === "Unsatisfactory: works outstanding") { state = "problem"; note = "Unsatisfactory: remedial works must be done (normally within 28 days)."; }
      if (i.key === "insurance" && d.short_lets === "No") { state = "problem"; note = "The policy doesn't cover short-term lets."; }
      if (i.key === "alarms" && (d.smoke === "No" || d.co === "No")) { state = "problem"; note = "Smoke or carbon monoxide alarms are missing."; }
      if (i.key === "furniture" && d.labels === "No") { state = "problem"; note = "Some furniture has no fire safety label."; }
      if (i.key === "consent" && [d.mortgage, d.freeholder, d.landlord].some((v) => typeof v === "string" && /waiting|Not asked|Not checked|Not yet/.test(v))) { state = "problem"; note = "Some permissions to short-let are still outstanding."; }
    }
    if (state === "soon") note = `Runs out ${ukDate(a?.expires_on)}.`;
    if (state === "expired") note = `Ran out ${ukDate(a?.expires_on)}.`;
    checks.push({ key: i.key, title: i.title, state, expires: a?.expires_on ?? null, note });
  }
  const counted = checks.filter((c) => c.state !== "na");
  const score = counted.length ? Math.round((100 * counted.filter((c) => c.state === "ok" || c.state === "soon").length) / counted.length) : 100;
  const total = items.length;
  const stage =
    o.status === "archived" ? "Archived" : o.status === "live" ? "Live" :
    total && approved === total ? "Ready to go live" :
    review > 0 || o.status === "submitted" ? "Ready to review" :
    o.source === "self" ? "In progress" :
    o.landlord_at || o.opened_at ? (o.source === "agent" ? "Agent working on it" : "Landlord working on it") :
    o.sent_at ? (o.source === "agent" ? "Waiting on agent" : "Waiting on landlord") : "Not sent yet";
  return { total, provided, approved, review, changes, progress: total ? Math.round((100 * provided) / total) : 0, checks, score, stage };
}
