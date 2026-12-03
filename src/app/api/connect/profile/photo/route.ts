import { randomBytes } from "node:crypto";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { cdb, myProfile } from "@/lib/connect";

export const dynamic = "force-dynamic";
const TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Upload your profile photo or business logo. A new key each time so browsers show the new one straight away. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  if (!(await myProfile(me.account_id))) bad("Save your profile first.");
  const form = await req.formData().catch(() => null);
  const f = form?.get("photo");
  if (!(f instanceof File) || !f.size) bad("Choose a photo.");
  if (!TYPES.includes(f.type)) bad("Use a JPG, PNG or WebP image.");
  if (f.size > 2 * 1024 * 1024) bad("That image is too big. Use one under 2 MB.");
  const bytes = Buffer.from(await f.arrayBuffer());
  const key = randomBytes(12).toString("hex");
  const s = await cdb();
  await s`update connect_profiles set photo = ${bytes}, photo_type = ${f.type}, photo_key = ${key} where account_id = ${me.account_id}`;
  return json({ photo: `/api/connect/photo/${key}` });
});

export const DELETE = handle(async () => {
  const me = await requireStaff(true);
  const s = await cdb();
  await s`update connect_profiles set photo = null, photo_type = null, photo_key = null where account_id = ${me.account_id}`;
  return json({ ok: true });
});
