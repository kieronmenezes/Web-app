import { db } from "./db";
import { bad, slugify } from "./http";
import { decrypt, encrypt } from "./crypto";
import { channelDb, accountProperties } from "./channels";
import { syncQuantity } from "./billing";
import { hostsOf, send } from "./notifications";

/**
 * Hospitable (Public API v2): the host pastes a Personal Access Token from Hospitable (Apps → API access),
 * and TrustiHost imports their properties and reservations. Read-only: nothing is changed in Hospitable.
 */

const SCHEMA = `
alter table accounts add column if not exists hospitable_token_enc text;
alter table accounts add column if not exists hospitable_synced_at timestamptz;
alter table accounts add column if not exists hospitable_error text;
alter table properties add column if not exists hospitable_id text;
create unique index if not exists properties_account_hospitable_idx on properties(account_id, hospitable_id);
`;
let ready: Promise<unknown> | null = null;
async function hdb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

const base = () => (process.env.HOSPITABLE_API_BASE || "https://public.api.hospitable.com/v2").replace(/\/$/, "");

export class HospitableError extends Error { constructor(message: string, public status = 0) { super(message); } }

async function call<T>(token: string, path: string, query: [string, string][] = []): Promise<T> {
  const u = new URL(base() + path);
  for (const [k, v] of query) u.searchParams.append(k, v);
  let res: Response;
  try {
    res = await fetch(u, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" }, signal: AbortSignal.timeout(25_000), cache: "no-store" });
  } catch { throw new HospitableError("Couldn't reach Hospitable. Try again in a minute."); }
  if (res.status === 401 || res.status === 403) throw new HospitableError("Hospitable didn't accept this token. Create a new Personal Access Token in Hospitable with read access to properties and reservations.", res.status);
  if (res.status === 429) throw new HospitableError("Hospitable is asking us to slow down. Try again in a minute.", 429);
  if (!res.ok) throw new HospitableError(`Hospitable replied with an error (${res.status}).`, res.status);
  return res.json() as Promise<T>;
}

type Page<T> = { data?: T[]; meta?: { current_page?: number; last_page?: number } };
async function all<T>(token: string, path: string, query: [string, string][] = [], max = 5000): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= 100; page++) {
    const r = await call<Page<T>>(token, path, [...query, ["page", String(page)], ["per_page", "100"]]);
    out.push(...(r.data ?? []));
    const last = r.meta?.last_page ?? page;
    if (page >= last || !(r.data ?? []).length || out.length >= max) break;
  }
  return out;
}

type HProperty = { id: string; name?: string | null; public_name?: string | null; listed?: boolean; currency?: string | null;
  address?: { street?: string | null; number?: string | null; city?: string | null; display?: string | null; postcode?: string | null } | null };
type Money = { amount?: number | null; currency?: string | null } | null | undefined;
type HReservation = {
  id: string; platform?: string | null; platform_id?: string | null; property_id?: string | null;
  arrival_date?: string | null; departure_date?: string | null; check_in?: string | null; check_out?: string | null;
  reservation_status?: { current?: { category?: string | null; sub_category?: string | null } | null } | null; status?: string | null;
  guests?: { total?: number | null; adult_count?: number | null; child_count?: number | null } | null;
  guest?: { first_name?: string | null; last_name?: string | null; full_name?: string | null; email?: string | null; phone_numbers?: string[] | null; phone?: string | null } | null;
  properties?: { id?: string }[] | null; property?: { id?: string } | null;
  financials?: { currency?: string | null; host?: { revenue?: Money; payout?: Money; host_payout?: Money } | null; guest?: { total_price?: Money } | null; total?: Money } | null;
};

const txt = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const day = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** Hospitable's platform names → TrustiHost's channels. */
export function hospitableChannel(p?: string | null) {
  const v = (p || "").toLowerCase();
  return v.includes("airbnb") ? "airbnb" : v.includes("booking") ? "booking" : /homeaway|vrbo/.test(v) ? "vrbo" : /direct|manual|website/.test(v) ? "direct" : v.includes("google") ? "google" : "other";
}
/** What the host earns from a stay, in pounds (Hospitable sends money in pence/cents). */
function earnings(r: HReservation): { total: number | null; currency: string | null } {
  const f = r.financials;
  const m = f?.host?.revenue ?? f?.host?.payout ?? f?.host?.host_payout ?? f?.guest?.total_price ?? f?.total;
  if (!m || typeof m.amount !== "number" || !Number.isFinite(m.amount)) return { total: null, currency: null };
  return { total: Math.round(m.amount) / 100, currency: (m.currency || f?.currency || "").toUpperCase().slice(0, 3) || null };
}
const status = (r: HReservation) => (r.reservation_status?.current?.category || r.status || "accepted").toLowerCase();

/* ---------- token ---------- */

export async function hospitableStatus(accountId: string) {
  const s = await hdb();
  const [a] = await s<{ on: boolean; synced_at: Date | null; error: string | null }[]>`select hospitable_token_enc is not null as on, hospitable_synced_at as synced_at, hospitable_error as error from accounts where id = ${accountId}`;
  if (!a?.on) return { connected: false as const };
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from properties where account_id = ${accountId} and hospitable_id is not null`;
  let bookings = 0;
  if (n) {
    const t = await channelDb(accountId);
    [{ n: bookings }] = await t<{ n: number }[]>`select count(*)::int as n from bookings where source = 'hospitable' and kind = 'booking' and check_out >= current_date`;
  }
  return { connected: true as const, properties: n, bookings, syncedAt: a.synced_at?.toISOString() ?? null, error: a.error };
}

async function tokenOf(accountId: string) {
  const s = await hdb();
  const [a] = await s<{ t: string | null }[]>`select hospitable_token_enc as t from accounts where id = ${accountId}`;
  return decrypt(a?.t);
}

export async function saveHospitableToken(accountId: string, raw: string) {
  const token = raw.replace(/^Bearer\s+/i, "").trim();
  if (token.length < 20 || token.length > 4000 || /\s/.test(token)) bad("Paste the whole Personal Access Token from Hospitable.");
  // Check it works before saving.
  await call<Page<HProperty>>(token, "/properties", [["page", "1"], ["per_page", "1"]]).catch((e) => bad(e instanceof HospitableError ? e.message : "Couldn't check the token with Hospitable."));
  const s = await hdb();
  await s`update accounts set hospitable_token_enc = ${encrypt(token)}, hospitable_error = null where id = ${accountId}`;
}

/** Forget the token. Imported listings stay (with their history); their Hospitable bookings are removed so they don't go stale. */
export async function removeHospitable(accountId: string) {
  const s = await hdb();
  await s`update accounts set hospitable_token_enc = null, hospitable_synced_at = null, hospitable_error = null where id = ${accountId}`;
  const ids = (await s<{ id: string }[]>`select id::text from properties where account_id = ${accountId} and hospitable_id is not null`).map((p) => p.id);
  if (ids.length) { const t = await channelDb(accountId); await t`delete from bookings where source = 'hospitable' and property_id::text = any(${ids})`; }
  await s`update properties set hospitable_id = null where account_id = ${accountId}`;
}

/* ---------- sync ---------- */

export type HospitableSync = { properties: number; added: number; linked: number; imported: number; removed: number; skipped: number };

export async function syncHospitable(accountId: string, announce = false): Promise<HospitableSync> {
  const token = await tokenOf(accountId);
  if (!token) bad("Connect Hospitable first.");
  const s = await hdb();
  try {
    const out = await run(accountId, token!, announce);
    await s`update accounts set hospitable_synced_at = now(), hospitable_error = null where id = ${accountId}`;
    return out;
  } catch (e) {
    const msg = e instanceof HospitableError ? e.message : "Something went wrong reading from Hospitable.";
    await s`update accounts set hospitable_error = ${msg} where id = ${accountId}`;
    if (e instanceof HospitableError) bad(msg, 502);
    throw e;
  }
}

async function run(accountId: string, token: string, announce: boolean): Promise<HospitableSync> {
  const s = await hdb();
  const list = await all<HProperty>(token, "/properties");
  let added = 0, linked = 0;
  const byHosp = new Map<string, string>();
  for (const h of list) {
    if (!h?.id) continue;
    const hid = String(h.id);
    const name = txt(h.name, 120) || txt(h.public_name, 120) || `Hospitable ${hid.slice(0, 8)}`;
    const city = txt(h.address?.city, 80) ?? "";
    const address = txt(h.address?.display, 200) ?? txt([h.address?.number, h.address?.street].filter(Boolean).join(" "), 200) ?? "";
    let [p] = await s<{ id: string }[]>`select id::text from properties where account_id = ${accountId} and hospitable_id = ${hid}`;
    if (!p) {
      // Same name as a listing already here (e.g. imported from Airbnb another way): link it instead of making a copy.
      [p] = await s<{ id: string }[]>`select id::text from properties where account_id = ${accountId} and hospitable_id is null and lower(trim(name)) = ${name.toLowerCase()} limit 1`;
      if (p) { await s`update properties set hospitable_id = ${hid} where id = ${p.id}`; linked++; }
    }
    if (!p) {
      let slug = slugify(name);
      if ((await s`select 1 from properties where slug = ${slug}`).length) slug = `${slug}-${hid.slice(0, 6)}`.slice(0, 70);
      [p] = await s<{ id: string }[]>`insert into properties (account_id, name, slug, city, address, hospitable_id) values (${accountId}, ${name}, ${slug}, ${city}, ${address}, ${hid}) returning id::text`;
      added++;
    } else {
      await s`update properties set city = case when city = '' then ${city} else city end, address = case when address = '' then ${address} else address end where id = ${p.id}`;
    }
    byHosp.set(hid, p.id);
  }
  if (added) await syncQuantity(accountId).catch(() => undefined);

  const t = await channelDb(accountId);
  const today = new Date().toISOString().slice(0, 10);
  const names = new Map((await accountProperties(accountId)).map((p) => [p.id, p.name]));
  const seen = new Set<string>();
  const notes: { kind: "new" | "cancelled"; propertyId: string; name: string | null; ci: string; co: string; channel: string; id: string }[] = [];
  let imported = 0, removed = 0, skipped = 0;
  const ids = [...byHosp.keys()];
  // Hospitable wants the properties named in each request; ask in small batches.
  for (let i = 0; i < ids.length; i += 20) {
    const batch = ids.slice(i, i + 20);
    const rows = await all<HReservation>(token, "/reservations", [
      ...batch.map((id): [string, string] => ["properties[]", id]),
      ["start_date", addDays(today, -90)], ["end_date", addDays(today, 540)], ["date_query", "checkin"], ["include", "guest,financials,properties"],
    ]);
    for (const r of rows) {
      const hid = r.property_id ?? r.properties?.[0]?.id ?? r.property?.id ?? (batch.length === 1 ? batch[0] : null);
      const propertyId = hid ? byHosp.get(String(hid)) : undefined;
      const ci = day(r.arrival_date ?? r.check_in), co = day(r.departure_date ?? r.check_out);
      if (!r.id || !propertyId || !ci || !co || co <= ci) { skipped++; continue; }
      const ext = String(r.id);
      seen.add(`${propertyId}:${ext}`);
      const g = r.guest ?? {};
      const name = txt(g.full_name, 120) ?? txt([g.first_name, g.last_name].filter(Boolean).join(" "), 120);
      const channel = hospitableChannel(r.platform);
      const st = status(r);
      if (st !== "accepted" && st !== "checkpoint") {
        const gone = (await t`delete from bookings where property_id = ${propertyId} and source = 'hospitable' and external_id = ${ext}`).count;
        removed += gone;
        if (gone && st === "cancelled" && co >= today) notes.push({ kind: "cancelled", propertyId, name, ci, co, channel, id: ext });
        continue;
      }
      const guests = r.guests?.total ?? (((r.guests?.adult_count ?? 0) + (r.guests?.child_count ?? 0)) || null);
      const { total, currency } = earnings(r);
      const phone = txt(g.phone_numbers?.[0] ?? g.phone, 40);
      const [row] = await t<{ inserted: boolean }[]>`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, guest_name, guests, total, currency, guest_email, guest_phone, note)
        values (${propertyId}, ${channel}, 'hospitable', ${ext}, ${ci}, ${co}, 'booking', ${name}, ${guests}, ${total}, ${total === null ? null : currency || "GBP"}, ${txt(g.email, 160)}, ${phone}, ${txt(r.platform_id, 60) ? `Code ${r.platform_id}` : null})
        on conflict (property_id, source, external_id) do update set channel = excluded.channel, check_in = excluded.check_in, check_out = excluded.check_out,
          guest_name = coalesce(excluded.guest_name, bookings.guest_name), guests = excluded.guests, total = coalesce(excluded.total, bookings.total), currency = coalesce(excluded.currency, bookings.currency),
          guest_email = coalesce(excluded.guest_email, bookings.guest_email), guest_phone = coalesce(excluded.guest_phone, bookings.guest_phone), note = excluded.note, updated_at = now()
        returning (xmax = 0) as inserted`;
      if (row?.inserted && co >= today) notes.push({ kind: "new", propertyId, name, ci, co, channel, id: ext });
      imported++;
    }
  }
  // Upcoming bookings Hospitable no longer lists (deleted there) are removed here too.
  const props = [...byHosp.values()];
  if (props.length) {
    const ours = await t<{ property_id: string; external_id: string }[]>`select property_id::text, external_id from bookings where source = 'hospitable' and property_id::text = any(${props}) and check_in >= ${addDays(today, -90)}::date and check_in <= ${addDays(today, 540)}::date`;
    for (const b of ours) if (!seen.has(`${b.property_id}:${b.external_id}`)) { await t`delete from bookings where source = 'hospitable' and property_id = ${b.property_id} and external_id = ${b.external_id}`; removed++; }
  }
  if (announce && notes.length) {
    const to = await hostsOf(accountId);
    const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    for (const n of notes.slice(0, 25)) {
      const where = names.get(n.propertyId) ?? "listing", when = `${nice(n.ci)} – ${nice(n.co)}`;
      await send(accountId, to, n.kind === "new"
        ? { kind: "channel_booking", url: "/channels", dedupe: `hospitable:new:${n.id}`, title: `New booking from Hospitable: ${where}`, body: `${n.name || "A guest"}, ${when}.` }
        : { kind: "channel_booking", url: "/channels", dedupe: `hospitable:cancel:${n.id}`, title: `Cancelled in Hospitable: ${where}`, body: `${n.name || "A guest"}, ${when}. The dates are free again.` }).catch(() => undefined);
    }
  }
  return { properties: list.length, added, linked, imported, removed, skipped };
}

/** Accounts connected to Hospitable that haven't synced for a while (for the scheduled sync). */
export async function staleHospitableAccounts(minutes = 25) {
  const s = await hdb();
  return (await s<{ id: string }[]>`select id::text from accounts where hospitable_token_enc is not null and (hospitable_synced_at is null or hospitable_synced_at < now() - make_interval(mins => ${minutes})) order by hospitable_synced_at nulls first limit 20`).map((a) => a.id);
}
