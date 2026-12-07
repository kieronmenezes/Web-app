import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { videosConfigured, videoUploadResponse } from "@/lib/videos";
import { requireWhatsApp, waDb, WA_MAX_VIDEO, WA_VIDEO_TYPES } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** Gives the browser a short-lived pass to upload a video for a WhatsApp chat straight to Blob storage. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  await requireWhatsApp(me.account_id);
  if (!videosConfigured()) bad("Video uploads aren't switched on yet.", 503);
  const body = await req.json().catch(() => bad("Bad upload request."));
  return json(await videoUploadResponse(req, body, async (pathname, clientPayload) => {
    let p: { threadId?: string } = {};
    try { p = JSON.parse(clientPayload || "{}"); } catch {}
    const id = String(p.threadId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
    const t = await waDb(me.account_id);
    const [th] = await t`select 1 from wa_threads where id = ${id}`;
    if (!th) bad("Conversation not found.", 404);
    if (!pathname.startsWith(`whatsapp/${id}/`)) bad("Upload path doesn't match the conversation.", 403);
    return { allowedContentTypes: WA_VIDEO_TYPES, maximumSizeInBytes: WA_MAX_VIDEO, tokenPayload: id };
  }));
});
