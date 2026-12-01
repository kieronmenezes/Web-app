import { head } from "@vercel/blob";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str, readPhotos } from "@/lib/http";
import { loadClean, requireCleaningPlan, mediaUrl } from "@/lib/cleaning";
import { VIDEO_TYPES, blobAccess, videosConfigured } from "@/lib/videos";

export const dynamic = "force-dynamic";

/**
 * Add a photo (multipart form) or register an uploaded video (JSON) to a clean.
 * Adding media to a photo/video task ticks it.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t, clean } = await loadClean(me.account_id, id);
  if (clean.status !== "in_progress") bad("Start the clean first.", 409);
  const isForm = (req.headers.get("content-type") || "").includes("multipart/form-data");
  let taskId: string | null, stage: string, newId: string;
  if (isForm) {
    const form = await req.formData();
    taskId = (form.get("taskId") as string) || null;
    stage = String(form.get("stage") || "other");
    const [p] = await readPhotos(form, "photo", 1);
    if (!p) bad("Add a photo.");
    await checkTask(t, id, taskId);
    [{ id: newId }] = await t<{ id: string }[]>`insert into clean_media (clean_id, task_id, stage, kind, mime, data, size) values (${id}, ${taskId}, ${safeStage(stage)}, 'photo', ${p.mime}, ${p.data}, ${p.data.length}) returning id`;
  } else {
    if (!videosConfigured()) bad("Video uploads aren't switched on yet.", 503);
    const body = await req.json().catch(() => ({}));
    taskId = typeof body.taskId === "string" ? body.taskId : null;
    stage = String(body.stage || "other");
    const url = str(body.url, 1000, "Video link"), pathname = str(body.pathname, 500, "Video path");
    if (!pathname.startsWith(`cleans/${id}/`)) bad("That video doesn't belong to this clean.", 403);
    let host = ""; try { host = new URL(url).hostname; } catch { bad("Bad video link."); }
    if (!host.endsWith(".blob.vercel-storage.com")) bad("Bad video link.");
    const meta = await head(url).catch(() => null);
    if (!meta || meta.pathname !== pathname || !VIDEO_TYPES.includes(meta.contentType)) bad("We couldn't find that uploaded video. Try again.", 404);
    await checkTask(t, id, taskId);
    [{ id: newId }] = await t<{ id: string }[]>`insert into clean_media (clean_id, task_id, stage, kind, mime, blob_url, blob_access, size)
      values (${id}, ${taskId}, ${safeStage(stage)}, 'video', ${meta.contentType}, ${meta.url}, ${blobAccess()}, ${meta.size}) returning id`;
  }
  if (taskId) await t`update clean_tasks set done = true, done_at = now(), done_by = ${me.id} where id = ${taskId}`;
  return json({ id: newId, url: mediaUrl(newId, me.account_id) }, 201);
});

const safeStage = (s: string) => (["before", "after", "damage", "other"].includes(s) ? s : "other");
async function checkTask(t: Awaited<ReturnType<typeof loadClean>>["t"], cleanId: string, taskId: string | null) {
  if (!taskId) return;
  const [k] = await t`select 1 from clean_tasks where id = ${taskId} and clean_id = ${cleanId}`;
  if (!k) bad("Task not found.", 404);
}
