import { createHmac, timingSafeEqual } from "crypto";
import { rawProfile } from "./property-profile-server";
import { autoCancelled, newAutoCleans } from "./clean-alerts";
import { db } from "./db";
import { HttpError } from "./errors";
import { channelDb, accountProperties, dedupe } from "./channels";
import { getAccount } from "./billing";
import { planIncludes } from "./plans";
import { twilioReady, twilio, portalUrl } from "./alerts";

/**
 * Cleaning Portal: turnover cleans created from bookings, per-property checklists (with before/after videos),
 * an inventory count against target levels, and damage reports into the Maintenance queue.
 * Everything is stored in the host's own database.
 */

const CLEANING_SCHEMA = `
create table if not exists checklist_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  section text not null,
  label text not null,
  kind text not null default 'check',   -- check | photo | video
  required boolean not null default false,
  position int not null default 0
);
create index if not exists checklist_items_property_idx on checklist_items(property_id, position);
create table if not exists inventory_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  name text not null,
  par int not null default 1,           -- the level to keep in stock
  unit text not null default '',
  position int not null default 0
);
create index if not exists inventory_items_property_idx on inventory_items(property_id, position);
create table if not exists cleans (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  auto_key text,                         -- 'auto:<date>' for cleans made from bookings
  scheduled_date date not null,
  due_date date,                         -- next guests' check-in
  status text not null default 'scheduled', -- scheduled | in_progress | done | cancelled
  cleaner_id uuid,
  host_notes text,
  guests int,
  nights int,
  guest_name text,
  started_at timestamptz,
  finished_at timestamptz,
  finish_note text,
  created_at timestamptz not null default now(),
  unique (property_id, auto_key)
);
create index if not exists cleans_date_idx on cleans(scheduled_date);
create table if not exists clean_tasks (
  id uuid primary key default gen_random_uuid(),
  clean_id uuid not null references cleans(id) on delete cascade,
  section text not null,
  label text not null,
  kind text not null default 'check',
  required boolean not null default false,
  position int not null default 0,
  done boolean not null default false,
  done_at timestamptz,
  done_by uuid,
  note text
);
create index if not exists clean_tasks_clean_idx on clean_tasks(clean_id, position);
create table if not exists clean_media (
  id uuid primary key default gen_random_uuid(),
  clean_id uuid not null references cleans(id) on delete cascade,
  task_id uuid references clean_tasks(id) on delete set null,
  stage text not null default 'other',   -- before | after | damage | other
  kind text not null,                    -- photo | video
  mime text not null,
  data bytea,                            -- photos
  blob_url text,                         -- videos (Vercel Blob)
  blob_access text,
  size bigint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists clean_media_clean_idx on clean_media(clean_id);
create table if not exists inventory_counts (
  clean_id uuid not null references cleans(id) on delete cascade,
  item_id uuid not null,
  name text not null,
  par int not null,
  unit text not null default '',
  count int not null,
  counted_at timestamptz not null default now(),
  primary key (clean_id, item_id)
);
-- Ghost Frame: the host's "picture-perfect" photo of each room. Cleaners line their camera up with it and the AI compares.
create table if not exists room_refs (
  property_id uuid not null,
  section text not null,
  mime text not null,
  data bytea not null,
  updated_at timestamptz not null default now(),
  primary key (property_id, section)
);
alter table clean_media add column if not exists section text;
alter table clean_media add column if not exists ai jsonb;
alter table cleans add column if not exists ready_alerted boolean not null default false;
alter table cleans add column if not exists checkout_time text;   -- 'HH:MM', the leaving guests' check-out
alter table cleans add column if not exists checkin_time text;    -- 'HH:MM', the next guests' check-in
alter table cleans add column if not exists auto_cancelled boolean not null default false; -- cancelled by TrustiHost because the booking went, so it may come back
-- Saved filters on the Cleaning Portal board (per staff member); one can be pinned as the default view.
create table if not exists clean_views (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null,
  name text not null,
  filters jsonb not null default '{}',
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists clean_views_staff_idx on clean_views(staff_id, created_at);
`;

/** Starting checklist for a property that hasn't set its own. */
export const DEFAULT_CHECKLIST: { section: string; label: string; kind?: "check" | "photo" | "video"; required?: boolean }[] = [
  { section: "On arrival", label: "Video walkthrough of every room before you start", kind: "video", required: true },
  { section: "On arrival", label: "Check for damage, breakages or missing items (report any below)" },
  { section: "Kitchen", label: "Dishes washed, dried and put away" },
  { section: "Kitchen", label: "Fridge and freezer emptied of guest food, wiped" },
  { section: "Kitchen", label: "Hob, oven, microwave and kettle cleaned" },
  { section: "Kitchen", label: "Bins emptied with new liners" },
  { section: "Bathrooms", label: "Toilet, shower, bath and sink cleaned and disinfected" },
  { section: "Bathrooms", label: "Mirrors and glass streak-free" },
  { section: "Bathrooms", label: "Fresh towels laid out (2 per guest)" },
  { section: "Bedrooms", label: "Fresh linen on every bed" },
  { section: "Bedrooms", label: "Under beds and in drawers checked for left items" },
  { section: "Living areas", label: "Floors vacuumed and mopped" },
  { section: "Living areas", label: "Surfaces, switches and remote controls wiped" },
  { section: "Finish", label: "Heating or air conditioning set back to standard" },
  { section: "Finish", label: "Windows closed and locked, lights off" },
  { section: "Finish", label: "Keys returned / lockbox code reset" },
  { section: "Finish", label: "Video walkthrough of every room when finished", kind: "video", required: true },
];

/** Starting supplies list (target level to keep in the property). */
export const DEFAULT_INVENTORY: { name: string; par: number; unit?: string }[] = [
  { name: "Toilet rolls", par: 6 }, { name: "Hand soap", par: 2, unit: "bottles" }, { name: "Shower gel", par: 2, unit: "bottles" },
  { name: "Shampoo", par: 2, unit: "bottles" }, { name: "Dishwasher tablets", par: 10 }, { name: "Washing-up liquid", par: 1, unit: "bottles" },
  { name: "Coffee pods", par: 10 }, { name: "Tea bags", par: 10 }, { name: "Bin bags", par: 10 },
  { name: "Bath towels", par: 4 }, { name: "Hand towels", par: 4 }, { name: "Bed linen sets", par: 2 },
];

type Sql = Awaited<ReturnType<typeof channelDb>>;
const ready = new WeakMap<object, Promise<void>>();
/** The host's database with cleaning (and booking) tables ready. */
export async function cleaningDb(accountId: string): Promise<Sql> {
  const t = await channelDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(CLEANING_SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

/** Cleaning is in Pro and Complete (and older accounts that signed up before packages); always on for TrustiHost. */
export async function requireCleaningPlan(accountId: string) {
  const a = await getAccount(accountId);
  if (!a) throw new HttpError(404, "Account not found.");
  if (!a.is_owner && !planIncludes(a.plan_tier ?? "pro", "cleaning")) throw new HttpError(403, "The Cleaning Portal is included in the Pro and Complete packages. Switch package on the Billing page.");
}

export async function propertyIdsOf(accountId: string) {
  return (await accountProperties(accountId)).map((p) => p.id);
}

/** Gives a property the starting checklist and supplies list if it has none yet. */
export async function ensureTemplates(t: Sql, propertyId: string) {
  const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from checklist_items where property_id = ${propertyId}`;
  if (!n) for (const [i, c] of DEFAULT_CHECKLIST.entries())
    await t`insert into checklist_items (property_id, section, label, kind, required, position) values (${propertyId}, ${c.section}, ${c.label}, ${c.kind ?? "check"}, ${!!c.required}, ${i})`;
  const [{ m }] = await t<{ m: number }[]>`select count(*)::int as m from inventory_items where property_id = ${propertyId}`;
  if (!m) for (const [i, it] of DEFAULT_INVENTORY.entries())
    await t`insert into inventory_items (property_id, name, par, unit, position) values (${propertyId}, ${it.name}, ${it.par}, ${it.unit ?? ""}, ${i})`;
}

/** Copies the property's current checklist onto a clean (so later template edits don't change past cleans). */
export async function snapshotTasks(t: Sql, cleanId: string, propertyId: string) {
  const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from clean_tasks where clean_id = ${cleanId}`;
  if (n) return;
  await ensureTemplates(t, propertyId);
  await t`insert into clean_tasks (clean_id, section, label, kind, required, position)
    select ${cleanId}, section, label, kind, required, position from checklist_items where property_id = ${propertyId} order by position`;
}

/**
 * Creates a clean for every check-out (from the Channel Manager's bookings) in the next 60 days, due before the next
 * check-in, and cancels scheduled cleans whose check-out disappeared (cancelled booking).
 */
export async function generateCleans(accountId: string) {
  const t = await cleaningDb(accountId);
  const ids = await propertyIdsOf(accountId);
  if (!ids.length) return;
  const rows = dedupe(await t<{ id: string; property_id: string; channel: string; source: string; check_in: string; check_out: string; guests: number | null; guest_name: string | null; kind: string }[]>`
    select id, property_id, channel, source, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, guests, guest_name, kind
    from bookings where property_id = any(${ids}) and kind = 'booking' and check_out >= current_date - 1 and check_out <= current_date + 60 order by check_in`);
  // Stays Best Bookings passes on to other hosts don't need a clean here (cleaners only see the stays being kept).
  const passed = await import("./best-bookings").then((m) => m.passedStayIds(accountId)).catch(() => new Set<string>());
  const byProp = new Map<string, typeof rows>();
  for (const r of rows) if (!passed.has(r.id)) byProp.set(r.property_id, [...(byProp.get(r.property_id) ?? []), r]);
  const [{ before }] = await t<{ before: number }[]>`select count(*)::int as before from cleans where property_id = any(${ids})`;
  const wanted = new Set<string>();
  const created: { id: string; property_id: string; scheduled_date: string; due_date: string | null; status: string; cleaner_id: string | null }[] = [];
  const usual = new Map<string, string | null>();
  for (const [pid, list] of byProp) {
    list.sort((a, b) => a.check_in.localeCompare(b.check_in));
    const outs = new Map<string, (typeof list)[number]>();
    for (const b of list) outs.set(b.check_out, b);
    for (const [date, b] of outs) {
      const next = list.find((x) => x.check_in >= date);
      const nights = Math.round((Date.parse(b.check_out) - Date.parse(b.check_in)) / 86400000);
      wanted.add(`${pid}|auto:${date}`);
      const [row] = await t<{ id: string; inserted: boolean }[]>`insert into cleans (property_id, auto_key, scheduled_date, due_date, guests, nights, guest_name)
        values (${pid}, ${"auto:" + date}, ${date}, ${next?.check_in ?? null}, ${b.guests}, ${nights}, ${b.guest_name})
        on conflict (property_id, auto_key) do update set due_date = excluded.due_date, guests = coalesce(excluded.guests, cleans.guests),
          nights = excluded.nights, guest_name = coalesce(excluded.guest_name, cleans.guest_name),
          status = case when cleans.status = 'cancelled' and cleans.auto_cancelled then 'scheduled' else cleans.status end, auto_cancelled = false
        returning id, (xmax = 0) as inserted`;
      if (row?.inserted && date >= new Date().toISOString().slice(0, 10)) {
        // A brand-new clean: hand it to the home's usual cleaner, if it has one.
        if (!usual.has(pid)) usual.set(pid, await usualCleaner(accountId, pid));
        const who = usual.get(pid) ?? null;
        if (who) await t`update cleans set cleaner_id = ${who} where id = ${row.id}`;
        created.push({ id: row.id, property_id: pid, scheduled_date: date, due_date: next?.check_in ?? null, status: "scheduled", cleaner_id: who });
      }
    }
  }
  // a booking that was cancelled no longer needs its clean (unless the cleaner already started)
  const autos = await t<{ id: string; property_id: string; auto_key: string; scheduled_date: string; due_date: string | null; cleaner_id: string | null }[]>`
    select id, property_id, auto_key, to_char(scheduled_date, 'YYYY-MM-DD') as scheduled_date, to_char(due_date, 'YYYY-MM-DD') as due_date, cleaner_id
    from cleans where property_id = any(${ids}) and auto_key is not null and status = 'scheduled' and scheduled_date >= current_date`;
  for (const c of autos) if (!wanted.has(`${c.property_id}|${c.auto_key}`)) {
    await t`update cleans set status = 'cancelled', auto_cancelled = true where id = ${c.id}`;
    await autoCancelled(accountId, { ...c, status: "cancelled" }).catch((e) => console.error("cancel alert failed", e));
  }
  await newAutoCleans(accountId, created, { firstRun: before === 0 }).catch((e) => console.error("new clean alerts failed", e));
}

/** The home's usual cleaner (set in the home's Operations → Cleaning settings), if they're still on the team. */
async function usualCleaner(accountId: string, propertyId: string): Promise<string | null> {
  const id = (await rawProfile(propertyId).catch(() => ({} as Record<string, never>)))?.cleaning?.usual_cleaner;
  if (typeof id !== "string") return null;
  const s = await db();
  const [ok] = await s`select 1 from technicians where id = ${id} and account_id = ${accountId} and active and not maintenance_only`;
  return ok ? id : null;
}

/* ---------- signed links for clean photos and videos ---------- */
function secret() { const s = process.env.SESSION_SECRET; if (!s) throw new Error("SESSION_SECRET is not set"); return s; }
export const mediaSig = (id: string, accountId: string) => createHmac("sha256", secret()).update(`clean-media:${accountId}:${id}`).digest("base64url").slice(0, 32);
export const mediaUrl = (id: string, accountId: string) => `/api/clean-media/${id}?a=${accountId}&sig=${mediaSig(id, accountId)}`;
export function mediaSigOk(id: string, accountId: string, sig: string) {
  const want = mediaSig(id, accountId);
  return sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}

type Who = { id: string; account_id: string; cleaning_only?: boolean };

/** Signed link to a room's picture-perfect photo (`v` busts the cache when the host replaces it). */
const refSig = (accountId: string, propertyId: string, section: string) => createHmac("sha256", secret()).update(`room-ref:${accountId}:${propertyId}:${section}`).digest("base64url").slice(0, 32);
export const refUrl = (accountId: string, propertyId: string, section: string, v: Date | string) =>
  `/api/clean-media/ref?a=${accountId}&p=${propertyId}&s=${encodeURIComponent(section)}&v=${new Date(v).getTime()}&sig=${refSig(accountId, propertyId, section)}`;
export function refSigOk(accountId: string, propertyId: string, section: string, sig: string) {
  const want = refSig(accountId, propertyId, section);
  return sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
/** Every room at a property that has a picture-perfect photo. */
export async function roomRefs(t: Sql, accountId: string, propertyId: string) {
  const rows = await t<{ section: string; updated_at: Date }[]>`select section, updated_at from room_refs where property_id = ${propertyId} order by section`;
  return rows.map((r) => ({ section: r.section, url: refUrl(accountId, propertyId, r.section, r.updated_at) }));
}

/** Loads a clean that belongs to this account, or throws 404. Cleaning-only logins only see cleans assigned to them. */
export async function loadClean(me: Who, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "Clean not found.");
  const t = await cleaningDb(me.account_id);
  const ids = await propertyIdsOf(me.account_id);
  const [c] = await t<{ id: string; property_id: string; status: string; cleaner_id: string | null }[]>`select * from cleans where id = ${id} and property_id = any(${ids})`;
  if (!c || c.status === "deleted" || (me.cleaning_only && c.cleaner_id !== me.id)) throw new HttpError(404, "Clean not found.");
  return { t, clean: c };
}

/** Rooms in this clean that have a picture-perfect photo but no matching Ghost Frame photo yet. */
export async function missingGhosts(t: Sql, cleanId: string, propertyId: string) {
  const rows = await t<{ section: string }[]>`
    select r.section from room_refs r
    where r.property_id = ${propertyId}
      and exists (select 1 from clean_tasks k where k.clean_id = ${cleanId} and k.section = r.section)
      and not exists (select 1 from clean_media m where m.clean_id = ${cleanId} and m.stage = 'ghost' and m.section = r.section)
    order by r.section`;
  return rows.map((r) => r.section);
}

/** What still blocks finishing a clean. */
export async function finishProblems(t: Sql, cleanId: string, propertyId: string) {
  const problems: string[] = [];
  const open = await t<{ label: string; kind: string; id: string }[]>`select id, label, kind from clean_tasks where clean_id = ${cleanId} and required and not done`;
  for (const o of open) problems.push(`Required: ${o.label}`);
  for (const room of await missingGhosts(t, cleanId, propertyId)) problems.push(`Ghost Frame photo: ${room}`);
  const [{ items }] = await t<{ items: number }[]>`select count(*)::int as items from inventory_items where property_id = ${propertyId}`;
  const [{ counted }] = await t<{ counted: number }[]>`select count(*)::int as counted from inventory_counts where clean_id = ${cleanId}`;
  if (items && counted < items) problems.push(`Inventory: ${items - counted} item${items - counted === 1 ? "" : "s"} not counted yet`);
  return problems;
}

/** Reads an optional 'HH:MM' time from a request body (24-hour clock). */
export function timeOf(v: unknown, label: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new HttpError(400, `Choose a ${label} time from the list.`);
  return v;
}

/** Reads an optional guest count (1 to 50) from a request body. */
export function guestsOf(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 50) throw new HttpError(400, "Choose how many guests are checking in.");
  return n;
}

export async function cleanerIds(accountId: string) {
  const s = await db();
  return s<{ id: string; name: string; phone: string; is_cleaner: boolean }[]>`select id, name, phone, is_cleaner from technicians where account_id = ${accountId} and active and not maintenance_only order by is_cleaner desc, name`;
}
