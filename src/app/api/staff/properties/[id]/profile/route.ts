import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { maskProfile, ownProperty, pdb, photoUrl, rawProfile, saveKnowledge, saveTab } from "@/lib/property-profile-server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Everything set up for one home: its details, settings and photos. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  const p = await ownProperty(me.account_id, id);
  const s = await pdb();
  const photos = await s<{ key: string; caption: string }[]>`select key, caption from property_photos where property_id = ${id} order by position, created_at`;
  const data = maskProfile(await rawProfile(id));
  return json({
    property: { id: p.id, name: p.name, slug: p.slug, city: p.city, address: p.address, notes: p.notes, active: p.active, repull: !!p.repull_id, sites: ((data.repull as { channels?: string[] } | undefined)?.channels ?? []), code: p.code ?? null, kind: p.kind === "room" ? "room" : "property", building: p.building ?? "" },
    data, photos: photos.map((x) => ({ key: x.key, url: photoUrl(x.key), caption: x.caption })),
  });
});

/** Save one tab of settings ({tab, values}), the Knowledge hub ({knowledge}) or the home's basics ({property}). */
export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  const cur = await ownProperty(me.account_id, id);
  const body = await req.json().catch(() => ({}));
  const s = await pdb();
  if (Array.isArray(body.knowledge)) return json({ knowledge: await saveKnowledge(id, body.knowledge) });
  if (typeof body.tab !== "string" || !body.values || typeof body.values !== "object") bad("Nothing to save.");
  const { data, columns } = await saveTab(id, body.tab, body.values);
  if (Object.keys(columns).length) {
    await s`update properties set city = ${columns.city ?? cur.city}, address = ${columns.address ?? cur.address}, name = ${columns.name || cur.name} where id = ${id}`;
  }
  return json({ ok: true, data: maskProfile(data) });
});
