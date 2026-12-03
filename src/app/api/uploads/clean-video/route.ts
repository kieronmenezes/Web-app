import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { loadClean, requireCleaningPlan } from "@/lib/cleaning";
import { VIDEO_TYPES, videosConfigured } from "@/lib/videos";

export const dynamic = "force-dynamic";

const MAX = 500 * 1024 * 1024; // walkthrough videos can be long

/** Gives a cleaner's phone a short-lived token to upload a walkthrough video straight to Blob storage. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  if (!videosConfigured()) bad("Video uploads aren't switched on yet.", 503);
  const body = (await req.json().catch(() => bad("Bad upload request."))) as HandleUploadBody;
  return json(await handleUpload({
    body, request: req,
    onBeforeGenerateToken: async (pathname, clientPayload) => {
      let p: { cleanId?: string } = {};
      try { p = JSON.parse(clientPayload || "{}"); } catch {}
      const { clean } = await loadClean(me, String(p.cleanId));
      if (clean.status !== "in_progress") bad("Start the clean first.", 409);
      if (!pathname.startsWith(`cleans/${clean.id}/`)) bad("Upload path doesn't match the clean.", 403);
      return { allowedContentTypes: VIDEO_TYPES, maximumSizeInBytes: MAX, addRandomSuffix: true, tokenPayload: clean.id };
    },
  }));
});
