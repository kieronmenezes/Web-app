import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { sdb, siteFor } from "@/lib/booking-site";

export const dynamic = "force-dynamic";
const TYPES = ["image/png", "image/jpeg", "image/webp"];

export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await siteFor(me.account_id, me.account_name);
  const f = (await req.formData().catch(() => null))?.get("logo");
  if (!(f instanceof File) || !f.size) bad("Choose an image.");
  if (!TYPES.includes(f.type)) bad("Use a PNG, JPG or WebP image.");
  if (f.size > 1024 * 1024) bad("That image is too big. Use one under 1 MB.");
  const s = await sdb();
  await s`update booking_sites set logo = ${Buffer.from(await f.arrayBuffer())}, logo_type = ${f.type}, logo_v = logo_v + 1 where account_id = ${me.account_id}`;
  return json({ ok: true });
});

export const DELETE = handle(async () => {
  const me = await requireStaff(true);
  const s = await sdb();
  await s`update booking_sites set logo = null, logo_type = null, logo_v = logo_v + 1 where account_id = ${me.account_id}`;
  return json({ ok: true });
});
