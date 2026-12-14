import { db } from "./db";
import { bad } from "./http";
import { encrypt, decrypt } from "./crypto";
import { ALL_TABS, TOPICS, tabByKey, type Field, type Knowledge, type ProfileData } from "./property-profile";

const SCHEMA = `
create table if not exists property_profiles (
  property_id uuid primary key references properties(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists property_photos (
  key text primary key,
  property_id uuid not null references properties(id) on delete cascade,
  position int not null default 0,
  data bytea not null,
  type text not null,
  caption text not null default '',
  created_at timestamptz not null default now()
);
alter table property_photos add column if not exists source text;
alter table property_photos add column if not exists broken boolean not null default false;
create index if not exists property_photos_prop_idx on property_photos(property_id, position);
create table if not exists property_days (
  property_id uuid not null references properties(id) on delete cascade,
  day date not null,
  price numeric(10,2),
  min_stay int,
  primary key (property_id, day)
);
alter table property_days add column if not exists no_checkin boolean not null default false;
alter table property_days add column if not exists no_checkout boolean not null default false;
alter table property_days add column if not exists note text;
`;
let ready: Promise<unknown> | null = null;
export async function pdb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

/** The property, checked to belong to this account. */
export async function ownProperty(accountId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("That listing doesn't exist.", 404);
  const s = await pdb();
  const [p] = await s<{ id: string; name: string; slug: string; city: string; address: string; notes: string; repull_id: string | null; active: boolean; code: string | null; kind: string; building: string }[]>`
    select * from properties where id = ${id} and account_id = ${accountId}`;
  if (!p) bad("That listing doesn't exist.", 404);
  return p;
}

export async function rawProfile(propertyId: string): Promise<ProfileData> {
  const s = await pdb();
  const [r] = await s<{ data: ProfileData }[]>`select data from property_profiles where property_id = ${propertyId}`;
  return r?.data ?? {};
}

/** Settings for the browser: secrets are replaced by a short hint such as "•••• 8268". */
export function maskProfile(data: ProfileData): ProfileData {
  const out: ProfileData = { ...data };
  for (const t of ALL_TABS) {
    const v = data[t.key]; if (!v) continue;
    const copy = { ...v };
    for (const f of t.fields) if (f.secret && typeof copy[f.key] === "string") {
      const plain = decrypt(copy[f.key] as string) ?? "";
      copy[f.key] = { set: true, hint: plain.length > 4 ? `•••• ${plain.slice(-4)}` : "••••" };
    }
    out[t.key] = copy;
  }
  return out;
}

function clean(f: Field, v: unknown): unknown {
  const label = f.label;
  if (v === null || v === undefined || v === "") return f.type === "checks" ? [] : f.type === "toggle" ? false : null;
  switch (f.type) {
    case "text": case "textarea": {
      if (typeof v !== "string") bad(`${label} must be text.`);
      const max = f.maxLen ?? (f.type === "text" ? 200 : 4000);
      const t = (v as string).trim();
      if (t.length > max) bad(`${label} is too long. Keep it under ${max} characters.`);
      return t;
    }
    case "number": case "money": case "percent": {
      const x = Number(v);
      if (!Number.isFinite(x)) bad(`${label} must be a number.`);
      const min = f.min ?? 0, max = f.type === "percent" ? 100 : f.type === "money" ? 100000 : (f.max ?? 999);
      if (x < min || x > max) bad(`${label} must be between ${min} and ${max}.`);
      return f.type === "number" ? Math.round(x) : Math.round(x * 100) / 100;
    }
    case "toggle": return v === true;
    case "time": if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) bad(`${label} must be a time like 15:00.`); return v;
    case "select": if (!f.options?.some((o) => o.v === v)) bad(`Choose an option for ${label}.`); return v;
    case "cleaner": if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) bad(`Choose someone for ${label}.`); return v;
    case "checks": {
      if (!Array.isArray(v)) bad(`${label} must be a list.`);
      return (v as unknown[]).filter((x): x is string => typeof x === "string" && !!f.options?.some((o) => o.v === x));
    }
  }
}

/** Save one tab. Fields stored on the property itself (name, city, address) are returned separately. */
export async function saveTab(propertyId: string, tabKey: string, values: Record<string, unknown>) {
  const tab = tabByKey(tabKey);
  if (!tab) bad("That section doesn't exist.");
  const data = await rawProfile(propertyId);
  const cur = { ...(data[tab!.key] ?? {}) };
  const columns: Record<string, string> = {};
  for (const f of tab!.fields) {
    if (!(f.key in values)) continue;
    const v = values[f.key];
    if (f.secret) {
      if (v && typeof v === "object") continue; // unchanged hint
      const t = clean(f, v) as string | null;
      if (t) cur[f.key] = encrypt(t); else delete cur[f.key];
      continue;
    }
    const c = clean(f, v);
    if (f.type === "cleaner" && c) {
      const s = await pdb();
      const [ok] = await s`select 1 from technicians t join properties p on p.account_id = t.account_id where p.id = ${propertyId} and t.id = ${c as string} and t.active and (t.cleaning_only or t.is_cleaner)`;
      if (!ok) bad("Choose a cleaner from your Cleaning team.");
    }
    if (f.column) { columns[f.column] = (c as string | null) ?? ""; continue; }
    cur[f.key] = c;
  }
  data[tab!.key] = cur;
  const s = await pdb();
  await s`insert into property_profiles (property_id, data) values (${propertyId}, ${s.json(data as never)})
    on conflict (property_id) do update set data = excluded.data, updated_at = now()`;
  return { data, columns };
}

/**
 * Fill in settings from another system (Airbnb and the rest, through Repull). Only empty fields are filled, so anything the host has
 * typed in TrustiHost is kept. Lists (amenities) gain any missing items. Values that don't fit a field are skipped.
 * `extra` is stored as-is under its own keys (e.g. data.repull).
 */
export async function fillProfile(propertyId: string, patch: Record<string, Record<string, unknown>>, extra: ProfileData = {}) {
  const data = await rawProfile(propertyId);
  let filled = 0;
  for (const [tabKey, values] of Object.entries(patch)) {
    const tab = tabByKey(tabKey); if (!tab) continue;
    const cur = { ...(data[tab.key] ?? {}) };
    for (const f of tab.fields) {
      if (f.column || !(f.key in values)) continue;
      let c: unknown;
      try { c = clean(f, values[f.key]); } catch { continue; }
      if (c === null || c === false || c === "" || (Array.isArray(c) && !c.length)) continue;
      const have = cur[f.key];
      if (f.type === "checks") {
        const list = Array.isArray(have) ? (have as string[]) : [];
        const add = (c as string[]).filter((x) => !list.includes(x));
        if (add.length) { cur[f.key] = [...list, ...add]; filled++; }
        continue;
      }
      if (have !== undefined && have !== null && have !== "" && have !== 0 && have !== false) continue;
      cur[f.key] = f.secret ? encrypt(c as string) : c;
      filled++;
    }
    data[tab.key] = cur;
  }
  Object.assign(data, extra);
  const s = await pdb();
  await s`insert into property_profiles (property_id, data) values (${propertyId}, ${s.json(data as never)})
    on conflict (property_id) do update set data = excluded.data, updated_at = now()`;
  return filled;
}

export async function saveKnowledge(propertyId: string, items: unknown) {
  if (!Array.isArray(items)) bad("Send a list of knowledge items.");
  if ((items as unknown[]).length > 200) bad("That's too many items. Keep it under 200.");
  const list: Knowledge[] = (items as Record<string, unknown>[]).map((x, i) => {
    const topic = TOPICS.includes(String(x?.topic)) ? String(x.topic) : "Other";
    const title = String(x?.title ?? "").trim().slice(0, 120);
    const body = String(x?.body ?? "").trim();
    if (!title && !body) bad(`Item ${i + 1} is empty.`);
    if (body.length > 3000) bad(`"${title || "An item"}" is too long. Keep it under 3,000 characters.`);
    const id = /^[a-z0-9]{6,20}$/.test(String(x?.id)) ? String(x.id) : Math.random().toString(36).slice(2, 12);
    return { id, topic, title, body };
  });
  const data = await rawProfile(propertyId);
  data.knowledge = list;
  const s = await pdb();
  await s`insert into property_profiles (property_id, data) values (${propertyId}, ${s.json(data as never)})
    on conflict (property_id) do update set data = excluded.data, updated_at = now()`;
  return list;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/**
 * Everything the guest assistant may use about a home: the host's notes, Knowledge hub items, and the
 * guest-facing parts of its settings. Door, lockbox and alarm codes are never included.
 */
export async function assistantKnowledge(propertyId: string): Promise<string> {
  let d: ProfileData;
  try { d = await rawProfile(propertyId); } catch { return ""; }
  const lines: string[] = [];
  const add = (label: string, v: unknown) => { const t = Array.isArray(v) ? v.join(", ") : str(v); if (t) lines.push(`${label}: ${t}`); };
  const a = d.arrival ?? {};
  add("Check-in from", a.checkin_from); add("Latest check-in", a.checkin_until); add("Check-out by", a.checkout_by);
  add("How guests get in", a.checkin_method); add("Arrival instructions", a.arrival_steps);
  add("Wi-Fi network", a.wifi_name); add("Wi-Fi password", a.wifi_password); add("Parking", a.parking);
  const l = d.location ?? {}; add("Neighbourhood", l.area); add("Getting there", l.getting_there);
  const am = d.amenities ?? {}; add("Amenities", am.list); add("Other amenities", am.extra);
  const r = d.rules ?? {};
  add("Pets", r.pets); add("Smoking", r.smoking); add("Parties", r.parties); add("Children", r.children);
  if (r.quiet_from && r.quiet_to) add("Quiet hours", `${r.quiet_from} to ${r.quiet_to}`); add("House rules", r.house_rules);
  const g = d.guidebook ?? {}; add("Where to eat and drink", g.eat); add("Things to do", g.do); add("Shops and essentials", g.shops); add("In an emergency", g.emergency);
  const u = d.upkeep ?? {}; add("Fuse box", u.fuse_box); add("Stopcock", u.stopcock); add("Boiler", u.boiler); add("Bin day", u.bin_day); add("Bins and recycling", u.bins);
  for (const k of d.knowledge ?? []) lines.push(`${k.topic}${k.title ? ` - ${k.title}` : ""}: ${k.body}`);
  return lines.join("\n");
}

/**
 * What an AI reply to a guest may use about a home: the listing essentials, settings and Knowledge hub. Before a booking is
 * confirmed, the Wi-Fi password, arrival steps and anything filed under "Arrival and access" are held back (Airbnb shares
 * those only once a guest has booked). Door, lockbox and alarm codes are never included.
 */
export async function replyKnowledge(propertyId: string, booked: boolean): Promise<string> {
  let d: ProfileData;
  try { d = await rawProfile(propertyId); } catch { return ""; }
  const lines: string[] = [];
  const add = (label: string, v: unknown) => { const t = Array.isArray(v) ? v.join(", ") : str(v); if (t) lines.push(`${label}: ${t}`); };
  const e = d.essentials ?? {};
  add("Listing title", e.listing_title); add("Type of home", e.type); add("Bedrooms", e.bedrooms); add("Beds", e.beds); add("Bathrooms", e.bathrooms);
  add("Sleeps (most guests)", e.sleeps); add("Description", typeof e.summary === "string" ? e.summary.slice(0, 1500) : "");
  const a = d.arrival ?? {};
  add("Check-in from", a.checkin_from); add("Latest check-in", a.checkin_until); add("Check-out by", a.checkout_by); add("How guests get in", a.checkin_method);
  if (booked) { add("Arrival instructions", a.arrival_steps); add("Wi-Fi network", a.wifi_name); add("Wi-Fi password", a.wifi_password); }
  else if (a.wifi_name || a.wifi_password) lines.push("Wi-Fi: yes (details are shared once the booking is confirmed)");
  add("Parking", a.parking);
  const l = d.location ?? {}; add("Neighbourhood", l.area); add("Getting there", l.getting_there);
  const am = d.amenities ?? {}; add("Amenities", am.list); add("Other amenities", am.extra);
  const r = d.rules ?? {};
  add("Pets", r.pets); add("Smoking", r.smoking); add("Parties", r.parties); add("Children", r.children);
  if (r.quiet_from && r.quiet_to) add("Quiet hours", `${r.quiet_from} to ${r.quiet_to}`); add("House rules", r.house_rules);
  const g = d.guidebook ?? {}; add("Where to eat and drink", g.eat); add("Things to do", g.do); add("Shops and essentials", g.shops); add("In an emergency", g.emergency);
  if (booked) { const u = d.upkeep ?? {}; add("Bin day", u.bin_day); add("Bins and recycling", u.bins); add("Boiler", u.boiler); add("Fuse box", u.fuse_box); }
  for (const k of d.knowledge ?? []) {
    if (!booked && /arrival|access/i.test(k.topic)) continue;
    lines.push(`${k.topic}${k.title ? ` - ${k.title}` : ""}: ${k.body}`);
  }
  return lines.join("\n");
}

/** The price and minimum stay for each night, for the calendars. */
export async function nightlyRates(propertyIds: string[], from: string, to: string) {
  const out: Record<string, { base: number | null; weekend: number | null; minStay: number | null; currency: string; days: Record<string, { price: number | null; min: number | null; noIn?: boolean; noOut?: boolean; note?: string | null }> }> = {};
  if (!propertyIds.length) return out;
  const s = await pdb();
  const profiles = await s<{ property_id: string; data: ProfileData }[]>`select property_id, data from property_profiles where property_id = any(${propertyIds})`;
  const days = await s<{ property_id: string; day: string; price: string | null; min_stay: number | null; no_checkin: boolean; no_checkout: boolean; note: string | null }[]>`
    select property_id, to_char(day, 'YYYY-MM-DD') as day, price, min_stay, no_checkin, no_checkout, note from property_days where property_id = any(${propertyIds}) and day >= ${from} and day < ${to}`;
  for (const id of propertyIds) {
    const p = profiles.find((x) => x.property_id === id)?.data ?? {};
    const num = (v: unknown) => (typeof v === "number" && v > 0 ? v : null);
    out[id] = { base: num(p.base?.nightly), weekend: num(p.base?.weekend), minStay: num(p.general?.min_stay), currency: str(p.base?.currency) || "GBP", days: {} };
  }
  for (const d of days) out[d.property_id].days[d.day] = { price: d.price === null ? null : Number(d.price), min: d.min_stay,
    ...(d.no_checkin ? { noIn: true } : {}), ...(d.no_checkout ? { noOut: true } : {}), ...(d.note ? { note: d.note } : {}) };
  return out;
}

export async function coverKeys(propertyIds: string[]) {
  if (!propertyIds.length) return new Map<string, string>();
  const s = await pdb();
  const rows = await s<{ property_id: string; key: string }[]>`
    select distinct on (property_id) property_id, key from property_photos where property_id = any(${propertyIds}) and not broken order by property_id, position, created_at`;
  return new Map(rows.map((r) => [r.property_id, r.key]));
}
export const photoUrl = (key: string) => `/api/property-photo/${key}`;
/** True when the bytes really are a JPEG, PNG or WebP picture (not an error page saved as a photo). */
export function looksLikeImage(b: Uint8Array) {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // JPEG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // PNG
  return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50; // WebP
}

/**
 * What someone fixing something at this home needs: where it is, how to get in, and where the fuse box and stopcock are.
 * Door, lockbox and alarm codes are only included when `codes` is true (an admin, or the person the job is given to).
 */
export async function siteInfo(propertyId: string, codes: boolean) {
  const s = await pdb();
  const [p] = await s<{ address: string; city: string }[]>`select address, city from properties where id = ${propertyId}`;
  const d = await rawProfile(propertyId);
  const get = (tab: string, key: string) => { const v = d[tab]?.[key]; return typeof v === "string" && v.trim() ? v.trim() : null; };
  const secret = (tab: string, key: string) => { const v = get(tab, key); return v ? (codes ? decrypt(v) : "hidden") : null; };
  const address = [p?.address, p?.city, get("location", "postcode")].filter(Boolean).join(", ");
  return {
    address: address || null,
    getIn: get("arrival", "checkin_method"), keys: get("access", "key_location"), building: get("access", "building"),
    lockbox: secret("access", "lockbox"), alarm: secret("access", "alarm"), parking: get("arrival", "parking"),
    wifiName: get("arrival", "wifi_name"), wifiPassword: get("arrival", "wifi_password"),
    fuseBox: get("upkeep", "fuse_box"), stopcock: get("upkeep", "stopcock"), boiler: get("upkeep", "boiler"),
    plumber: get("upkeep", "plumber"), electrician: get("upkeep", "electrician"), handyman: get("upkeep", "handyman"),
    codesHidden: !codes,
  };
}
