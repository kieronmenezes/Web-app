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
/**
 * Newer Blob stores sign in with Vercel's built-in project key (OIDC) instead of a read-write token. Vercel then
 * sets BLOB_STORE_ID (or <PREFIX>_STORE_ID) and the key arrives on its own, so uploads use presigned links.
 */
function blobStoreId(): string | null {
  if (process.env.BLOB_STORE_ID) return process.env.BLOB_STORE_ID;
  for (const [k, v] of Object.entries(process.env)) {
    if (k.endsWith("_STORE_ID") && v?.startsWith("store_")) { process.env.BLOB_STORE_ID = v; return v; }
  }
  return null;
}
blobStoreId();
export const videosConfigured = () => !!blobToken() || !!blobStoreId();
/** "token": the older read-write token. "presigned": the newer project key. */
export const blobMode = (): "token" | "presigned" => (blobToken() ? "token" : "presigned");
/** What the browser needs to upload a video, or null when videos are off. */
export const videoSetup = () => (videosConfigured() ? { access: blobAccess(), mode: blobMode() } : null);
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

type UploadRules = { allowedContentTypes: string[]; maximumSizeInBytes: number; tokenPayload: string };
/**
 * Answers a browser's video upload request using whichever kind of Blob key the store has.
 * `check` runs the same permission checks either way and returns the upload rules.
 */
export async function videoUploadResponse(req: Request, body: unknown, check: (pathname: string, clientPayload: string | null) => Promise<UploadRules>) {
  const client = await import("@vercel/blob/client");
  if (blobMode() === "token") {
    return client.handleUpload({
      body: body as import("@vercel/blob/client").HandleUploadBody, request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => ({ ...(await check(pathname, clientPayload)), addRandomSuffix: true }),
    });
  }
  const { issueSignedToken } = await import("@vercel/blob");
  return client.handleUploadPresigned({
    body: body as import("@vercel/blob/client").HandleUploadPresignedBody, request: req,
    // We don't ask Blob to call us back after an upload, so no real key is needed to check its signature.
    webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY || "unused",
    getSignedToken: async (pathname, clientPayload) => {
      const rules = await check(pathname, clientPayload);
      const token = await issueSignedToken({
        pathname, operations: ["put"], validUntil: Date.now() + 60 * 60 * 1000,
        allowedContentTypes: rules.allowedContentTypes, maximumSizeInBytes: rules.maximumSizeInBytes,
      });
      return { token, urlOptions: { allowedContentTypes: rules.allowedContentTypes, maximumSizeInBytes: rules.maximumSizeInBytes, addRandomSuffix: true } };
    },
  });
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
