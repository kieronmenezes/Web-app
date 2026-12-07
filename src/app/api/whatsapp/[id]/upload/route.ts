import { head } from "@vercel/blob";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { blobAccess, videosConfigured } from "@/lib/videos";
import { requireWhatsApp, saveFile, waDb, WA_MAX_DIRECT, WA_MAX_PHOTO, WA_MAX_VIDEO, WA_PHOTO_TYPES, WA_VIDEO_TYPES } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/**
 * Gets a photo or video ready to send on WhatsApp. Photos and short videos come as a form;
 * longer videos are uploaded to Blob storage first and arrive here as { url, pathname }.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireWhatsApp(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
  const t = await waDb(me.account_id);
  const [th] = await t`select 1 from wa_threads where id = ${id}`;
  if (!th) bad("Conversation not found.", 404);
  if ((req.headers.get("content-type") || "").includes("multipart/form-data")) {
    const form = await req.formData().catch(() => bad("Bad upload."));
    const f = form.get("file");
    if (!f || typeof f === "string") bad("Add a photo or video.");
    const isPhoto = WA_PHOTO_TYPES.includes(f.type), isVideo = WA_VIDEO_TYPES.includes(f.type);
    if (!isPhoto && !isVideo) bad("WhatsApp can send JPEG or PNG photos, and MP4 videos.");
    if (isPhoto && f.size > WA_MAX_PHOTO) bad("That photo is too big for WhatsApp (5 MB at most).");
    if (isVideo && f.size > WA_MAX_DIRECT) bad(videosConfigured() ? "That video is too big to upload this way. Try again." : "Videos over 4 MB need a Vercel Blob store connected to the project. Try a shorter clip.");
    return json({ id: await saveFile(me.account_id, id, { mime: f.type, data: Buffer.from(await f.arrayBuffer()), size: f.size }) }, 201);
  }
  if (!videosConfigured()) bad("Video uploads aren't switched on yet.", 503);
  const b = await req.json().catch(() => ({}));
  const url = str(b.url, 1000, "Video link"), pathname = str(b.pathname, 500, "Video path");
  if (!pathname.startsWith(`whatsapp/${id}/`)) bad("That video doesn't belong to this conversation.", 403);
  let host = ""; try { host = new URL(url).hostname; } catch { bad("Bad video link."); }
  if (!host.endsWith(".blob.vercel-storage.com")) bad("Bad video link.");
  const meta = await head(url).catch(() => null);
  if (!meta || meta.pathname !== pathname || !WA_VIDEO_TYPES.includes(meta.contentType)) bad("We couldn't find that uploaded video. Try again.", 404);
  if (meta.size > WA_MAX_VIDEO) bad("That video is too big for WhatsApp (16 MB at most). Try a shorter clip.");
  return json({ id: await saveFile(me.account_id, id, { mime: meta.contentType, blobUrl: meta.url, blobAccess: blobAccess(), size: meta.size }) }, 201);
});
