import { get } from "@vercel/blob";
import { db } from "@/lib/db";
import { handle, bad } from "@/lib/http";
import { videoSigOk } from "@/lib/videos";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Plays a video for anyone holding its signed link (handed only to the guest and the team). Supports seeking. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const sig = new URL(req.url).searchParams.get("sig") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !videoSigOk(id, sig)) bad("Video not found.", 404);
  const s = await db();
  const [v] = await s<{ url: string; access: "public" | "private"; content_type: string }[]>`select url, access, content_type from videos where id = ${id}`;
  if (!v) bad("Video not found.", 404);
  if (v.access === "public") return Response.redirect(v.url, 302);
  const range = req.headers.get("range");
  const r = await get(v.url, { access: "private", headers: range ? { range } : undefined });
  if (!r || r.statusCode !== 200) bad("Video not found.", 404);
  const h = new Headers({ "Content-Type": v.content_type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" });
  for (const k of ["content-length", "content-range", "etag"]) { const val = r.headers.get(k); if (val) h.set(k, val); }
  return new Response(r.stream, { status: h.has("content-range") ? 206 : 200, headers: h });
});
