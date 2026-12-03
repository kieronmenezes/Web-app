import { createHmac, timingSafeEqual } from "crypto";
import { tenantDb } from "./tenant";

/**
 * Guest videos live in Vercel Blob (connect a Blob store to the project; it sets BLOB_READ_WRITE_TOKEN).
 * Private stores are served through /api/videos/[id] so only people holding a signed link can watch.
 * Set BLOB_ACCESS=public only if your Blob store was created as public.
 */
/**
 * Vercel names the token BLOB_READ_WRITE_TOKEN, or <PREFIX>_READ_WRITE_TOKEN if a custom prefix was chosen when
 * connecting the store. Accept either, and hand it to the Blob library under the name it looks for.
 */
function blobToken(): string | null {
  if (process.env.BLOB_READ_WRITE_TOKEN) return process.env.BLOB_READ_WRITE_TOKEN;
  for (const [k, v] of Object.entries(process.env)) {
    if (k.endsWith("_READ_WRITE_TOKEN") && v?.startsWith("vercel_blob_rw_")) { process.env.BLOB_READ_WRITE_TOKEN = v; return v; }
  }
  return null;
}
blobToken();
export const videosConfigured = () => !!blobToken();
export const blobAccess = (): "public" | "private" => (process.env.BLOB_ACCESS === "public" ? "public" : "private");

export const MAX_VIDEOS = 2;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/3gpp", "video/x-m4v"];

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}
export function videoSig(id: string, accountId: string) {
  return createHmac("sha256", secret()).update(`video:${accountId}:${id}`).digest("base64url").slice(0, 32);
}
export function videoSigOk(id: string, accountId: string, sig: string) {
  const want = videoSig(id, accountId);
  return sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
export const videoUrl = (id: string, accountId: string) => `/api/videos/${id}?a=${accountId}&sig=${videoSig(id, accountId)}`;

export async function videosOf(issueId: string, accountId: string) {
  const s = await tenantDb(accountId);
  return s<{ id: string; kind: string; content_type: string; size: string; poster_photo_id: string | null }[]>`
    select id, kind, content_type, size, poster_photo_id from videos where issue_id = ${issueId} order by created_at, id`;
}

/** Best-effort removal of stored video files (used when a property is deleted). */
export async function deleteVideoFiles(urls: string[]) {
  if (!urls.length || !videosConfigured()) return;
  try {
    const { del } = await import("@vercel/blob");
    await del(urls);
  } catch (e) {
    console.error("couldn't delete video files", e);
  }
}
