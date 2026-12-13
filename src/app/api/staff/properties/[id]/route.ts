import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { deleteVideoFiles } from "@/lib/videos";
import { syncQuantity } from "@/lib/billing";
import { balanceRepull } from "@/lib/repull-slots";
import { tenantDb } from "@/lib/tenant";
import { cleaningDb } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

/** Update a property's details, its assistant notes, or hide it from guests. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("That listing doesn't exist.", 404);
  const body = await req.json().catch(() => ({}));
  const s = await db();
  const [cur] = await s`select * from properties where id = ${id} and account_id = ${me.account_id}`;
  if (!cur) bad("That listing doesn't exist.", 404);
  const name = body.name !== undefined ? str(body.name, 120, "Listing name") : cur.name;
  const city = body.city !== undefined ? str(body.city, 80, "City", false) : cur.city;
  const address = body.address !== undefined ? str(body.address, 200, "Address", false) : cur.address;
  const notes = body.notes !== undefined ? str(body.notes, 8000, "Notes", false) : cur.notes;
  const kind = body.kind === "room" || body.kind === "property" ? body.kind : cur.kind;
  const building = kind === "room" ? (body.building !== undefined ? str(body.building, 120, "Building", false) : cur.building) : "";
  if (kind === "room" && !building) bad("Building is required for a room.");
  const active = typeof body.active === "boolean" ? body.active : cur.active;
  // The account is checked again here, so a listing can only ever be changed by its own account.
  const [p] = await s`update properties set name = ${name}, city = ${city}, address = ${address}, notes = ${notes}, active = ${active}, kind = ${kind}, building = ${building}
    where id = ${id} and account_id = ${me.account_id} returning *`;
  if (!p) bad("That listing doesn't exist.", 404);
  if (active !== cur.active) {
    await syncQuantity(me.account_id, true);
    if (cur.repull_id) await balanceRepull(me.account_id).catch((e) => console.error("repull slots failed", e));
  }
  return json({ property: p });
});

/** Permanently remove a property and all of its reports, chats and photos. */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("That listing doesn't exist.", 404);
  const s = await db();
  const [own] = await s`select 1 from properties where id = ${id} and account_id = ${me.account_id}`;
  if (!own) bad("That listing doesn't exist.", 404);
  const t = await tenantDb(me.account_id);
  const videoUrls = (await t<{ url: string }[]>`select v.url from videos v join issues i on i.id = v.issue_id where i.property_id = ${id}`).map((v) => v.url);
  const reports = await t<{ id: string }[]>`delete from issues where property_id = ${id} returning id`; // messages, photos, videos, alerts cascade
  const ct = await cleaningDb(me.account_id); // cleans, checklists, supplies, bookings and calendar links for this property
  const cleanVideos = (await ct<{ blob_url: string }[]>`select m.blob_url from clean_media m join cleans c on c.id = m.clean_id where c.property_id = ${id} and m.blob_url is not null`).map((v) => v.blob_url);
  videoUrls.push(...cleanVideos);
  await ct`delete from cleans where property_id = ${id}`;
  await ct`delete from checklist_items where property_id = ${id}`;
  await ct`delete from inventory_items where property_id = ${id}`;
  await ct`delete from bookings where property_id = ${id}`;
  await ct`delete from calendar_feeds where property_id = ${id}`;
  const deleted = await s.begin(async (tx) => {
    if (reports.length) await tx`delete from issue_index where issue_id = any(${reports.map((r) => r.id)})`;
    const [p] = await tx`delete from properties where id = ${id} and account_id = ${me.account_id} returning name`;
    return p ? { name: p.name as string, reports: reports.length } : null;
  });
  if (!deleted) bad("That listing doesn't exist.", 404);
  await deleteVideoFiles(videoUrls);
  await syncQuantity(me.account_id, true);
  return json(deleted);
});
