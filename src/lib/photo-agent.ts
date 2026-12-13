import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { HttpError } from "./errors";
import { accountProperties, channelDb } from "./channels";
import { getAccount } from "./billing";
import { repull, repullCred } from "./repull";
import { aiConfigured } from "./ai";

/**
 * Trusti Agent → Photo Agent. Reads a listing's Airbnb photo tour (through Repull), asks Claude to look at every photo
 * and suggest the order that tends to win bookings (best shot as the cover, then the main living space, kitchen,
 * bedrooms, bathrooms, outside, the area), with captions and the weak or duplicate shots moved to the back. The host
 * adjusts it, then sends it: TrustiHost reorders the photos on Airbnb, sets the cover and (if chosen) updates captions.
 * Nothing is deleted, and nothing is sent until the host presses Send.
 */

const MODEL = "claude-opus-5-5";
let client: Anthropic | null = null;
const ai = () => (client ??= new Anthropic());

const SCHEMA = `
create table if not exists agent_photo_runs (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  suggestion jsonb not null,
  applied_at timestamptz,
  applied jsonb,
  created_by text not null default '',
  created_at timestamptz not null default now()
);
`;
type Sql = Awaited<ReturnType<typeof channelDb>>;
const ready = new WeakMap<object, Promise<void>>();
async function adb(accountId: string): Promise<Sql> {
  const t = await channelDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

export type Photo = { id: string; url: string; caption: string; sortOrder: number | null; roomId: string | null };
export type Room = { id: string; name: string };

async function listing(accountId: string, propertyId: string) {
  const a = await getAccount(accountId);
  const p = (await accountProperties(accountId)).find((x) => x.id === propertyId);
  if (!p) throw new HttpError(404, "Listing not found.");
  if (!p.repull_id) throw new HttpError(400, "Connect this listing to Airbnb first (Integrations → Booking sites).");
  const cred = await repullCred(a);
  if (!cred) throw new HttpError(400, "Connect Airbnb first (Integrations → Booking sites).");
  return { a, p, cred, base: `/v1/channels/airbnb/listings/${encodeURIComponent(p.repull_id)}` };
}

const pickUrl = (o: Record<string, unknown>) => {
  const keys = Object.keys(o).filter((k) => /url/i.test(k) && typeof o[k] === "string" && /^https:\/\//.test(o[k] as string));
  const rank = (k: string) => (/xx?l|large|original|full|hd/i.test(k) ? 0 : /medium|picture/i.test(k) ? 1 : /thumb|small/i.test(k) ? 3 : 2);
  keys.sort((x, y) => rank(x) - rank(y));
  return keys.length ? (o[keys[0]] as string) : "";
};
const rowsOf = (r: unknown): Record<string, unknown>[] => {
  if (Array.isArray(r)) return r;
  const o = (r ?? {}) as Record<string, unknown>;
  for (const k of ["data", "items", "photos", "rooms"]) if (Array.isArray(o[k])) return o[k] as Record<string, unknown>[];
  return [];
};

/** The listing's photos on Airbnb, in the order guests see them, and its rooms. */
export async function readPhotos(accountId: string, propertyId: string): Promise<{ photos: Photo[]; rooms: Room[] }> {
  const { cred, base } = await listing(accountId, propertyId);
  const [ph, rm] = await Promise.all([
    repull<unknown>(cred, "GET", `${base}/photos`),
    repull<unknown>(cred, "GET", `${base}/rooms`).catch(() => []),
  ]);
  const photos = rowsOf(ph).map((x) => ({
    id: String(x.photoAirbnbId ?? x.photo_id ?? x.id ?? ""), url: pickUrl(x), caption: typeof x.caption === "string" ? x.caption : "",
    sortOrder: typeof x.sortOrder === "number" ? x.sortOrder : null, roomId: x.roomAirbnbId != null ? String(x.roomAirbnbId) : null,
  })).filter((x) => x.id && x.url);
  const rooms = rowsOf(rm).map((x) => ({
    id: String(x.roomAirbnbId ?? x.room_id ?? x.id ?? ""),
    name: String(x.name ?? x.roomType ?? x.room_type ?? x.type ?? "Room").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
  })).filter((x) => x.id);
  return { photos, rooms };
}

const Suggestion = z.object({
  photos: z.array(z.object({
    index: z.number().int(),
    room: z.string().describe("What the photo shows, e.g. Living room, Kitchen, Bedroom 1, Bathroom, Garden, View, Local area, Detail"),
    score: z.number().int().describe("1-10: how well this photo sells the stay (light, sharpness, composition, how inviting)"),
    caption: z.string().describe("A short, specific caption guests would find useful, in British English, at most 100 characters"),
    issue: z.string().describe("Empty if fine; otherwise a short note such as 'Blurry', 'Too dark', 'Same as photo 4', 'Bins visible'"),
  })),
  order: z.array(z.number().int()).describe("Every photo index once, in the suggested display order"),
  summary: z.string().describe("Two or three sentences to the host: what changed and why"),
});
export type Suggest = { order: string[]; photos: Record<string, { room: string; score: number; caption: string; issue: string }>; summary: string; at: string };

/** Asks Claude to look at every photo and suggest the order, captions and which shots are weak. Saved so it can be reopened. */
export async function suggestOrder(accountId: string, propertyId: string, who: string): Promise<Suggest> {
  if (!aiConfigured()) throw new HttpError(503, "The AI isn't set up on this site yet (ANTHROPIC_API_KEY).");
  const { p } = await listing(accountId, propertyId);
  const { photos } = await readPhotos(accountId, propertyId);
  if (photos.length < 2) throw new HttpError(400, "This listing needs at least two photos on Airbnb.");
  const list = photos.slice(0, 60);
  const content: Anthropic.ContentBlockParam[] = [];
  list.forEach((ph, i) => {
    content.push({ type: "text", text: `Photo ${i}${ph.caption ? ` (current caption: ${ph.caption.slice(0, 120)})` : ""}` });
    content.push({ type: "image", source: { type: "url", url: ph.url } });
  });
  content.push({ type: "text", text: `These are the ${list.length} photos of the Airbnb listing "${p.name}" in their current order (photo 0 is the cover).
Suggest the order that will win the most bookings:
- Cover: the single most striking, bright, wide shot that sums up the stay (often the living space or a standout feature such as a view, hot tub or garden). Never a bathroom, a close-up or a dark photo.
- Then tell the story of the home the way a guest would walk through it: main living space, kitchen and dining, each bedroom (main bedroom first), bathrooms, then outside space, standout features and the local area.
- Keep photos of the same room together, best shot first.
- Move blurry, dark, near-duplicate or unflattering shots to the end and flag them in "issue".
Write captions in British English: specific and useful (what's in the room, beds, what the guest can do), no hype, no emojis.
Include every photo index exactly once in "order".` });
  const res = await ai().messages.parse({
    model: MODEL, max_tokens: 8000,
    output_config: { effort: "medium", format: zodOutputFormat(Suggestion) },
    messages: [{ role: "user", content }],
  });
  const out = res.parsed_output;
  if (!out) throw new HttpError(502, "The agent couldn't finish. Please try again.");
  const seen = new Set<number>();
  const order = [...out.order.filter((i) => i >= 0 && i < list.length && !seen.has(i) && (seen.add(i), true)), ...list.map((_, i) => i).filter((i) => !seen.has(i))];
  const by: Suggest["photos"] = {};
  for (const x of out.photos) if (list[x.index]) by[list[x.index].id] = { room: x.room.slice(0, 40), score: Math.max(1, Math.min(10, x.score)), caption: x.caption.slice(0, 120), issue: x.issue.slice(0, 80) };
  const s: Suggest = { order: [...order.map((i) => list[i].id), ...photos.slice(60).map((x) => x.id)], photos: by, summary: out.summary.slice(0, 600), at: new Date().toISOString() };
  const t = await adb(accountId);
  await t`insert into agent_photo_runs (property_id, suggestion, created_by) values (${propertyId}, ${t.json(s)}, ${who})`;
  return s;
}

export async function lastSuggestion(accountId: string, propertyId: string) {
  const t = await adb(accountId);
  const [r] = await t<{ suggestion: Suggest; applied_at: Date | null }[]>`select suggestion, applied_at from agent_photo_runs where property_id = ${propertyId} order by created_at desc limit 1`;
  return r ? { ...r.suggestion, applied_at: r.applied_at?.toISOString() ?? null } : null;
}

/**
 * Sends the host's chosen order to Airbnb: the whole tour order, then the cover, then (if asked) captions that changed.
 * Only photo ids already on the listing are accepted, and nothing is ever deleted.
 */
export async function applyOrder(accountId: string, propertyId: string, body: { order?: unknown; captions?: unknown }, who: string) {
  const { a, cred, base } = await listing(accountId, propertyId);
  if (a?.repull_push_calendar === false) throw new HttpError(400, "You've chosen not to let TrustiHost change anything on the booking sites (Integrations → Booking sites).");
  const { photos } = await readPhotos(accountId, propertyId);
  const ids = new Set(photos.map((p) => p.id));
  const order = Array.isArray(body.order) ? [...new Set(body.order.map(String))].filter((id) => ids.has(id)) : [];
  if (order.length < 2) throw new HttpError(400, "Choose an order first.");
  const write = (method: string, path: string, b: unknown) => repull(cred, method, path, { body: b, photoWrite: true });
  try {
    await write("PUT", `${base}/photos/order`, { photo_ids: order });
    await write("PUT", `${base}/photos/cover`, { photo_id: order[0] });
  } catch (e) { throw new HttpError(502, `Airbnb didn't accept the new order: ${(e as Error).message}`); }
  let captions = 0;
  const wanted = (body.captions && typeof body.captions === "object" ? body.captions : {}) as Record<string, unknown>;
  for (const ph of photos) {
    const c = wanted[ph.id];
    if (typeof c !== "string") continue;
    const next = c.trim().slice(0, 500);
    if (next === ph.caption.trim()) continue;
    try { await write("PATCH", `${base}/photos`, { photo_id: ph.id, caption: next || null }); captions++; }
    catch (e) { console.warn("photo caption not updated", ph.id, (e as Error).message); }
  }
  const t = await adb(accountId);
  await t`update agent_photo_runs set applied_at = now(), applied = ${t.json({ order, captions, by: who })}
    where id = (select id from agent_photo_runs where property_id = ${propertyId} order by created_at desc limit 1)`;
  return { ordered: order.length, captions };
}

/** Listings the Photo Agent can work on (connected to a booking site), with when it last ran. */
export async function agentListings(accountId: string) {
  const props = (await accountProperties(accountId)).filter((p) => p.active);
  const t = await adb(accountId);
  const runs = await t<{ property_id: string; created_at: Date; applied_at: Date | null }[]>`
    select distinct on (property_id) property_id::text, created_at, applied_at from agent_photo_runs order by property_id, created_at desc`;
  const by = new Map(runs.map((r) => [r.property_id, r]));
  return props.map((p) => ({ id: p.id, name: p.name, connected: !!p.repull_id, suggested_at: by.get(p.id)?.created_at?.toISOString() ?? null, applied_at: by.get(p.id)?.applied_at?.toISOString() ?? null }));
}
