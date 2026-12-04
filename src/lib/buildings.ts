import { randomBytes } from "crypto";
import { db } from "./db";
import { slugify } from "./http";

/**
 * Buildings group room listings (a hotel, B&B or shared house). Each building gets one QR code and stay code, so a host
 * prints one sign for the whole building: guests scan it, tap their room, and land on that room's report page.
 * Rooms are linked by the building name on each listing; the row here just gives that name a lasting link and code.
 */
export type Building = { id: string; name: string; slug: string; code: string; city: string; rooms: number };

/** Every building the account has rooms in (shown to guests), creating its link and code the first time. */
export async function accountBuildings(accountId: string): Promise<Building[]> {
  const s = await db();
  const names = await s<{ name: string; city: string; rooms: number }[]>`
    select min(trim(building)) as name, min(city) filter (where city <> '') as city, count(*)::int as rooms from properties
    where account_id = ${accountId} and kind = 'room' and trim(building) <> '' and active group by lower(trim(building)) order by 1`;
  if (!names.length) return [];
  const have = await s<{ id: string; name: string; slug: string; code: string }[]>`select id, name, slug, code from buildings where account_id = ${accountId}`;
  const out: Building[] = [];
  for (const n of names) {
    let b = have.find((h) => h.name.toLowerCase() === n.name.toLowerCase());
    if (!b) b = await createBuilding(accountId, n.name);
    out.push({ ...b, city: n.city ?? "", rooms: n.rooms });
  }
  return out;
}

async function createBuilding(accountId: string, name: string) {
  const s = await db();
  for (let i = 0; i < 8; i++) {
    const slug = `${slugify(name)}-${randomBytes(3).toString("hex")}`;
    // Stay codes are shared with listings, so a code never means two things.
    const [c] = await s<{ code: string }[]>`select th_code() as code`;
    if ((await s`select 1 from properties where code = ${c.code}`).length) continue;
    try {
      const [b] = await s<{ id: string; name: string; slug: string; code: string }[]>`insert into buildings (account_id, name, slug, code) values (${accountId}, ${name}, ${slug}, ${c.code})
        on conflict (account_id, lower(name)) do update set name = buildings.name returning id, name, slug, code`;
      return b;
    } catch (e) { if ((e as { code?: string }).code !== "23505") throw e; }
  }
  throw new Error("Couldn't make a code for that building. Try again.");
}

/** A building by its link, with the rooms guests can choose from. */
export async function buildingBySlug(slug: string) {
  const s = await db();
  const [b] = await s<{ id: string; account_id: string; name: string; slug: string; code: string }[]>`select id, account_id, name, slug, code from buildings where slug = ${slug}`;
  if (!b) return null;
  const rooms = await s<{ name: string; slug: string }[]>`select name, slug from properties
    where account_id = ${b.account_id} and kind = 'room' and active and lower(trim(building)) = lower(${b.name}) order by name`;
  return { ...b, rooms: rooms.map((r) => ({ ...r, label: roomLabel(r.name, b.name) })).sort((x, y) => x.label.localeCompare(y.label, "en", { numeric: true })) };
}

/** "Harbour Hotel · Room 101" → "Room 101" when shown under the building's own name. */
export const roomLabel = (name: string, building: string) => {
  const re = new RegExp(`^${building.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[·\\-–—:,]?\\s*`, "i");
  return name.replace(re, "").trim() || name;
};
