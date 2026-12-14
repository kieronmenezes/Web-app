import { randomBytes } from "node:crypto";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { looksLikeImage, ownProperty, pdb, photoUrl } from "@/lib/property-profile-server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX = 40;

const list = async (id: string) => {
  const s = await pdb();
  const rows = await s<{ key: string; caption: string }[]>`select key, caption from property_photos where property_id = ${id} order by position, created_at`;
  return rows.map((x) => ({ key: x.key, url: photoUrl(x.key), caption: x.caption }));
};

/** Add a photo of the home. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  await ownProperty(me.account_id, id);
  const form = await req.formData().catch(() => null);
  const f = form?.get("photo");
  if (!(f instanceof File) || !f.size) bad("Choose a photo.");
  if (!TYPES.includes(f.type)) bad("Use a JPG, PNG or WebP image.");
  if (f.size > 3 * 1024 * 1024) bad("That image is too big. Use one under 3 MB.");
  const s = await pdb();
  const [{ n, top }] = await s<{ n: number; top: number }[]>`select count(*)::int as n, coalesce(max(position), -1)::int as top from property_photos where property_id = ${id}`;
  if (n >= MAX) bad(`You can add up to ${MAX} photos for each home.`);
  const bytes = Buffer.from(await f.arrayBuffer());
  if (!looksLikeImage(bytes)) bad("That file isn't a picture we can show. Save it as a JPG or PNG and try again.");
  const caption = String(form?.get("caption") ?? "").trim().slice(0, 140);
  await s`insert into property_photos (key, property_id, position, data, type, caption) values (${randomBytes(12).toString("hex")}, ${id}, ${top + 1}, ${bytes}, ${f.type}, ${caption})`;
  return json({ photos: await list(id) }, 201);
});

/** Make a photo the cover, move it, or change its caption. */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  await ownProperty(me.account_id, id);
  const body = await req.json().catch(() => ({}));
  const s = await pdb();
  const keys = (await s<{ key: string }[]>`select key from property_photos where property_id = ${id} order by position, created_at`).map((r) => r.key);
  const at = keys.indexOf(String(body.key));
  if (at < 0) bad("That photo doesn't exist.", 404);
  if (typeof body.caption === "string") await s`update property_photos set caption = ${body.caption.trim().slice(0, 140)} where key = ${keys[at]}`;
  const to = body.cover ? 0 : typeof body.move === "number" ? Math.max(0, Math.min(keys.length - 1, at + Math.sign(body.move))) : at;
  if (to !== at) {
    const [k] = keys.splice(at, 1); keys.splice(to, 0, k);
    await s.begin(async (tx) => { for (const [i, key] of keys.entries()) await tx`update property_photos set position = ${i} where key = ${key}`; });
  }
  return json({ photos: await list(id) });
});

export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  await ownProperty(me.account_id, id);
  const key = new URL(req.url).searchParams.get("key") ?? "";
  const s = await pdb();
  await s`delete from property_photos where property_id = ${id} and key = ${key}`;
  return json({ photos: await list(id) });
});
