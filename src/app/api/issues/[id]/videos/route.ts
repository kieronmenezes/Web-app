import { head } from "@vercel/blob";
import { db } from "@/lib/db";
import { handle, json, bad, str } from "@/lib/http";
import { guestIssue, guestToken } from "@/lib/issues";
import { MAX_VIDEOS, VIDEO_TYPES, blobAccess, videosConfigured } from "@/lib/videos";

export const dynamic = "force-dynamic";

/** After a guest's video finishes uploading, attach it to their report. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!videosConfigured()) bad("Video uploads aren't switched on yet.", 503);
  const { id } = await ctx.params;
  const issue = await guestIssue(id, guestToken(req));
  const body = await req.json().catch(() => ({}));
  const url = str(body.url, 1000, "Video link");
  const pathname = str(body.pathname, 500, "Video path");
  if (!pathname.startsWith(`issues/${issue.id}/`)) bad("That video doesn't belong to this report.", 403);
  let host = "";
  try { host = new URL(url).hostname; } catch { bad("Bad video link."); }
  if (!host.endsWith(".blob.vercel-storage.com")) bad("Bad video link.");
  const meta = await head(url).catch(() => null);
  if (!meta || meta.pathname !== pathname) bad("We couldn't find that uploaded video. Try again.", 404);
  if (!VIDEO_TYPES.includes(meta.contentType)) bad("That file isn't a supported video.");
  const s = await db();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from videos where issue_id = ${issue.id}`;
  if (n >= MAX_VIDEOS) bad(`You can add up to ${MAX_VIDEOS} videos.`, 409);
  let poster: string | null = typeof body.posterPhotoId === "string" ? body.posterPhotoId : null;
  if (poster) {
    const ok = await s`select 1 from photos where id = ${poster} and issue_id = ${issue.id} and kind = 'frame'`.catch(() => []);
    if (!ok.length) poster = null;
  }
  await s`insert into videos (issue_id, pathname, url, access, content_type, size, poster_photo_id)
    values (${issue.id}, ${pathname}, ${meta.url}, ${blobAccess()}, ${meta.contentType}, ${meta.size}, ${poster})
    on conflict (pathname) do nothing`;
  await s`update issues set updated_at = now() where id = ${issue.id}`;
  return json({ ok: true }, 201);
});
