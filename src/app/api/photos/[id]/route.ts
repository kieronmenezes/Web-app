import { db } from "@/lib/db";
import { photoSig } from "@/lib/auth";
import { handle, bad } from "@/lib/http";
import { timingSafeEqual } from "crypto";

export const dynamic = "force-dynamic";

/** Serves a photo to anyone holding its signed link (handed out only to the guest and the team). */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const sig = new URL(req.url).searchParams.get("sig") ?? "";
  const want = photoSig(id);
  if (!/^[0-9a-f-]{36}$/i.test(id) || sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) bad("Photo not found.", 404);
  const s = await db();
  const [p] = await s<{ mime: string; data: Buffer }[]>`select mime, data from photos where id = ${id}`;
  if (!p) bad("Photo not found.", 404);
  return new Response(new Uint8Array(p.data), {
    headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=86400", "Content-Security-Policy": "default-src 'none'" },
  });
});
