import { get } from "@vercel/blob";
import "@/lib/videos"; // finds the Blob token whatever Vercel named it
import { handle, bad } from "@/lib/http";
import { cleaningDb, mediaSigOk } from "@/lib/cleaning";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Serves a clean's photo or video to anyone holding its signed link (only handed to the host's team). */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const account = q.get("a") ?? "", sig = q.get("sig") ?? "";
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(id) || !uuid.test(account) || !mediaSigOk(id, account, sig)) bad("Not found.", 404);
  const t = await cleaningDb(account);
  const [m] = await t<{ kind: string; mime: string; data: Buffer | null; blob_url: string | null; blob_access: string | null }[]>`select kind, mime, data, blob_url, blob_access from clean_media where id = ${id}`;
  if (!m) bad("Not found.", 404);
  if (m.kind === "photo" && m.data) return new Response(new Uint8Array(m.data), { headers: { "Content-Type": m.mime, "Cache-Control": "private, max-age=86400", "Content-Security-Policy": "default-src 'none'" } });
  if (!m.blob_url) bad("Not found.", 404);
  if (m.blob_access === "public") return Response.redirect(m.blob_url, 302);
  const range = req.headers.get("range");
  const r = await get(m.blob_url, { access: "private", headers: range ? { range } : undefined });
  if (!r || r.statusCode !== 200) bad("Not found.", 404);
  const h = new Headers({ "Content-Type": m.mime, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" });
  for (const k of ["content-length", "content-range", "etag"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(r.stream, { status: h.has("content-range") ? 206 : 200, headers: h });
});
