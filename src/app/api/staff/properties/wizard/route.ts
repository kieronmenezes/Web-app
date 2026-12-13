import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str, slugify } from "@/lib/http";
import { syncQuantity } from "@/lib/billing";
import { pdb, rawProfile, saveTab } from "@/lib/property-profile-server";
import { photoCaptions, wizardArea, wizardDescribe, wizardNames, wizardRules, wizardSuggest } from "@/lib/ai";
import { factsOf, bedsLine, EVERYDAY, STANDOUT, SAFETY, WINDOWS, type WizardData } from "@/lib/add-property";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const num = (v: unknown, lo: number, hi: number, dflt: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt; };
const money = (v: unknown) => { if (v === null || v === "" || v === undefined) return null; const x = Number(v); return Number.isFinite(x) && x >= 0 && x <= 100000 ? Math.round(x * 100) / 100 : null; };
const t = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const time = (v: unknown, d: string) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);

/** The walkthrough's answers, checked and trimmed. */
function clean(raw: Record<string, unknown>): WizardData {
  const a = (raw.address ?? {}) as Record<string, unknown>;
  const al = (raw.allow ?? {}) as Record<string, unknown>;
  const pin = raw.pin as { lat?: unknown; lng?: unknown } | null;
  const lat = Number(pin?.lat), lng = Number(pin?.lng);
  const pick = (v: unknown, from: [string, string][]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && from.some(([, k]) => k === x)) : []);
  const layout = (Array.isArray(raw.layout) ? raw.layout : []).slice(0, 30).map((r) => {
    const o: Record<string, number> = {};
    for (const [k, v] of Object.entries((r ?? {}) as Record<string, unknown>)) if (["Single", "Double", "King", "Super king", "Bunk bed", "Cot"].includes(k)) o[k] = num(v, 0, 10, 0);
    return o;
  });
  return {
    kind: raw.kind === "room" ? "room" : "property",
    special: t(raw.special, 1000),
    place: raw.place === "Private room" || raw.place === "Shared room" ? raw.place : "Entire place",
    type: t(raw.type, 40), building: t(raw.building, 120),
    address: { line1: t(a.line1, 160), line2: t(a.line2, 60), city: t(a.city, 80), postcode: t(a.postcode, 12).toUpperCase(), country: t(a.country, 60) || "United Kingdom" },
    pin: Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null,
    area: t(raw.area, 80),
    neighbourhood: t(raw.neighbourhood, 2000), getting_around: t(raw.getting_around, 2000), by_car: t(raw.by_car, 1500), by_air: t(raw.by_air, 1500), by_train: t(raw.by_train, 1500),
    guests: num(raw.guests, 1, 50, 2), bedrooms: num(raw.bedrooms, 0, 50, 1), beds: num(raw.beds, 0, 100, 1), bathrooms: num(raw.bathrooms, 0, 50, 1),
    bathroom_type: ["Private en-suite", "Private, outside the room", "Shared"].includes(String(raw.bathroom_type)) ? String(raw.bathroom_type) : "",
    layout, sofa_bed: raw.sofa_bed === true,
    amenities: pick(raw.amenities, EVERYDAY), standout: pick(raw.standout, STANDOUT), safety: pick(raw.safety, SAFETY),
    name: t(raw.name, 120), summary: t(raw.summary, 5000),
    min_stay: num(raw.min_stay, 1, 365, 1), max_stay: num(raw.max_stay, 1, 1000, 28),
    window: WINDOWS.includes(String(raw.window)) ? String(raw.window) : "6 months",
    approve: raw.approve === "auto" ? "auto" : "manual",
    allow: { children: al.children === true, infants: al.infants === true, pets: al.pets === true, smoking: al.smoking === true, events: al.events === true },
    quiet_from: time(raw.quiet_from, "22:00"), quiet_to: time(raw.quiet_to, "07:00"), rules: t(raw.rules, 4000),
    currency: raw.currency === "EUR" || raw.currency === "USD" ? raw.currency : "GBP",
    nightly: money(raw.nightly), weekend: money(raw.weekend), cleaning: money(raw.cleaning),
    management: raw.management === null || raw.management === "" ? null : (() => { const x = Number(raw.management); return Number.isFinite(x) && x >= 0 && x <= 100 ? x : null; })(),
  };
}

const where = (d: WizardData) => [d.address.line2, d.address.line1, d.area, d.address.city, d.address.postcode, d.address.country].filter(Boolean).join(", ")
  + (d.pin ? ` (map position ${d.pin.lat.toFixed(5)}, ${d.pin.lng.toFixed(5)})` : "");

/** Finds the map position (and neighbourhood name) for a UK address. */
async function locate(d: WizardData): Promise<{ lat: number; lng: number; area: string } | null> {
  const pc = d.address.postcode.replace(/\s+/g, "");
  if (pc) {
    try {
      const r = await fetch(`${process.env.POSTCODES_API ?? "https://api.postcodes.io"}/postcodes/${encodeURIComponent(pc)}`, { signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const j = (await r.json()) as { result?: { latitude: number; longitude: number; admin_ward?: string; admin_district?: string } };
        if (j.result?.latitude) return { lat: j.result.latitude, lng: j.result.longitude, area: j.result.admin_ward || j.result.admin_district || "" };
      }
    } catch { /* try the full address below */ }
  }
  const q = [d.address.line1, d.address.city, d.address.postcode, d.address.country].filter(Boolean).join(", ");
  if (!q) return null;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
      { headers: { "user-agent": "TrustiHost property setup" }, signal: AbortSignal.timeout(6000) });
    const j = r.ok ? ((await r.json()) as { lat: string; lon: string }[]) : [];
    if (j[0]) return { lat: Number(j[0].lat), lng: Number(j[0].lon), area: "" };
  } catch { /* no map position */ }
  return null;
}

/** The location details another room in the same building already has, so new rooms don't ask again. */
async function buildingInfo(accountId: string, building: string) {
  if (!building) return null;
  const s = await db();
  const [p] = await s<{ id: string; address: string; city: string }[]>`
    select id, address, city from properties where account_id = ${accountId} and kind = 'room' and lower(trim(building)) = lower(${building.trim()})
      and (address <> '' or city <> '') order by created_at limit 1`;
  if (!p) return null;
  const prof = await rawProfile(p.id);
  const loc = (prof.location ?? {}) as Record<string, string>;
  const pin = (prof.pin ?? prof.repull ?? {}) as Record<string, unknown>;
  return {
    id: p.id, address: { line1: p.address, line2: "", city: p.city, postcode: loc.postcode ?? "", country: loc.country || "United Kingdom" },
    area: loc.area ?? "", neighbourhood: loc.neighbourhood ?? "", getting_around: loc.getting_there ?? "", by_car: loc.by_car ?? "", by_air: loc.by_air ?? "", by_train: loc.by_train ?? "",
    pin: Number.isFinite(Number(pin.lat)) && Number.isFinite(Number(pin.lng)) && pin.lat != null ? { lat: Number(pin.lat), lng: Number(pin.lng) } : null,
  };
}

export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? "");

  if (action === "captions") {
    const imgs = (Array.isArray(body.images) ? body.images : []).slice(0, 12)
      .filter((x: { data?: unknown; type?: unknown }) => typeof x?.data === "string" && x.data.length < 2_000_000 && ["image/jpeg", "image/png", "image/webp"].includes(String(x.type)));
    return json({ captions: (await photoCaptions(imgs)) ?? [] });
  }

  const d = clean((body.data ?? {}) as Record<string, unknown>);
  const facts = factsOf(d);
  switch (action) {
    case "building": return json({ info: await buildingInfo(me.account_id, d.building) });
    case "locate": return json({ pin: await locate(d) });
    case "area": return json({ area: await wizardArea({ location: where(d), city: d.address.city, facts }) });
    case "suggest": return json({ suggest: await wizardSuggest({ location: where(d), city: d.address.city, facts }) });
    case "names": return json({ names: (await wizardNames(facts)) ?? [] });
    case "describe": return json({ text: await wizardDescribe(facts) });
    case "rules": return json({ text: await wizardRules(facts) });
    case "create": break;
    default: bad("Unknown step.");
  }

  // Create the listing with everything from the walkthrough.
  const name = str(d.name, 120, "The listing name");
  if (d.kind === "room" && !d.building) bad("Choose the building this room is in.");
  const from = d.kind === "room" ? await buildingInfo(me.account_id, d.building) : null;
  const addr = d.address.line1 || d.address.city ? d.address : from?.address ?? d.address;
  const s = await db();
  let slug = slugify(name);
  if ((await s`select 1 from properties where slug = ${slug}`).length) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  const line = [addr.line2, addr.line1].filter(Boolean).join(", ");
  const [p] = await s<{ id: string }[]>`insert into properties (account_id, name, slug, city, address, notes, kind, building)
    values (${me.account_id}, ${name}, ${slug}, ${addr.city}, ${line}, '', ${d.kind}, ${d.kind === "room" ? d.building : ""}) returning id`;
  if (!p) bad("Couldn't add the listing.");
  const id = p.id;
  const amen = [...d.amenities, ...d.standout, ...d.safety, ...(d.sofa_bed ? ["Sofa bed"] : [])];
  const both = d.allow.children && d.allow.infants;
  const tabs: [string, Record<string, unknown>][] = [
    ["essentials", {
      listing_title: name, summary: d.summary, special: d.special, place: d.kind === "room" ? "Private room" : d.place,
      type: d.kind === "room" ? "Private room" : d.type || null, sleeps: d.guests,
      bedrooms: d.kind === "room" ? 1 : d.bedrooms, beds: d.kind === "room" ? Object.values(d.layout[0] ?? {}).reduce((a, b) => a + (b ?? 0), 0) : d.beds,
      bathrooms: d.kind === "room" ? (d.bathroom_type === "Shared" ? 0 : 1) : d.bathrooms,
      bathroom_type: d.kind === "room" ? d.bathroom_type || null : null, sleeping: bedsLine(d),
    }],
    ["location", {
      postcode: addr.postcode || null, country: addr.country || null, area: d.area || from?.area || null,
      neighbourhood: d.neighbourhood || from?.neighbourhood || null, getting_there: d.getting_around || from?.getting_around || null,
      by_car: d.by_car || from?.by_car || null, by_air: d.by_air || from?.by_air || null, by_train: d.by_train || from?.by_train || null,
    }],
    ["amenities", { list: amen }],
    ["rules", {
      pets: d.allow.pets ? "Allowed" : "Not allowed", smoking: d.allow.smoking ? "Allowed" : "Not allowed", parties: d.allow.events ? "Allowed" : "Not allowed",
      children: both ? "Welcome" : d.allow.infants ? "Babies welcome, not older children" : d.allow.children ? "Welcome" : "Not suitable for children",
      quiet_from: d.quiet_from, quiet_to: d.quiet_to, house_rules: d.rules,
    }],
    ["base", { nightly: d.nightly, weekend: d.weekend, currency: d.currency }],
    ["fees", { cleaning: d.cleaning, management: d.management }],
    ["general", { min_stay: d.min_stay, max_stay: Math.max(d.min_stay, d.max_stay) }],
    ["booking_rules", { window: d.window }],
    ["instant", { direct: d.approve === "auto", who: d.approve === "auto" ? "Guests with verified ID" : null }],
  ];
  try {
    for (const [k, v] of tabs) await saveTab(id, k, v);
    const pin = d.pin ?? from?.pin ?? null;
    const data = await rawProfile(id);
    data.pin = pin;
    data.setup = { by: "walkthrough", at: new Date().toISOString() };
    const q = await pdb();
    await q`update property_profiles set data = ${q.json(data as never)}, updated_at = now() where property_id = ${id}`;
  } catch (e) {
    await s`delete from properties where id = ${id}`; // don't leave half a listing behind
    throw e;
  }
  await syncQuantity(me.account_id, true).catch((e) => console.error("billing sync after add", e));
  return json({ id }, 201);
});
