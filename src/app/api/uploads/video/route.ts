import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { tenantDb } from "@/lib/tenant";
import { handle, json, bad } from "@/lib/http";
import { guestIssue } from "@/lib/issues";
import { MAX_VIDEOS, MAX_VIDEO_BYTES, VIDEO_TYPES, videosConfigured } from "@/lib/videos";

export const dynamic = "force-dynamic";

/** Hands a guest's browser a short-lived token to upload a video straight to Blob storage. */
export const POST = handle(async (req: Request) => {
  if (!videosConfigured()) bad("Video uploads aren't switched on yet.", 503);
  const body = (await req.json().catch(() => bad("Bad upload request."))) as HandleUploadBody;
  const result = await handleUpload({
    body,
    request: req,
    onBeforeGenerateToken: async (pathname, clientPayload) => {
      let p: { issueId?: string; token?: string } = {};
      try { p = JSON.parse(clientPayload || "{}"); } catch {}
      const issue = await guestIssue(String(p.issueId), p.token ?? null);
      if (!pathname.startsWith(`issues/${issue.id}/`)) bad("Upload path doesn't match the report.", 403);
      const s = await tenantDb(issue.account_id);
      const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from videos where issue_id = ${issue.id}`;
      if (n >= MAX_VIDEOS) bad(`You can add up to ${MAX_VIDEOS} videos.`, 409);
      return { allowedContentTypes: VIDEO_TYPES, maximumSizeInBytes: MAX_VIDEO_BYTES, addRandomSuffix: true, tokenPayload: issue.id };
    },
  });
  return json(result);
});
