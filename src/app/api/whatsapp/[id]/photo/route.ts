import { requireStaff } from "@/lib/auth";
import { handle, json, bad, readPhotos } from "@/lib/http";
import { contactPhoto, requireWhatsApp, setContactPhoto } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;

async function who(ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  await requireWhatsApp(me.account_id);
  const { id } = await ctx.params;
  if (!UUID.test(id)) bad("Conversation not found.", 404);
  return { me, id };
}

/** The picture the team added for this WhatsApp contact. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { me, id } = await who(ctx);
  const p = await contactPhoto(me.account_id, id);
  if (!p) bad("No photo.", 404);
  return new Response(new Uint8Array(p.data), { headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=86400", "Content-Security-Policy": "default-src 'none'" } });
});

/** Add or change the contact's picture (a form with "photo"). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { me, id } = await who(ctx);
  const form = await req.formData().catch(() => bad("Bad upload."));
  const [p] = await readPhotos(form, "photo", 1);
  if (!p) bad("Add a photo.");
  await setContactPhoto(me.account_id, id, p);
  return json({ ok: true });
});

export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { me, id } = await who(ctx);
  await setContactPhoto(me.account_id, id, null);
  return json({ ok: true });
});
