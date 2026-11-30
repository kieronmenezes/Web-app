import { photoSig } from "@/lib/auth";
import { handle, bad } from "@/lib/http";
import { tenantDb } from "@/lib/tenant";
import { timingSafeEqual } from "crypto";

export const dynamic = "force-dynamic";

/** Serves a photo to anyone holding its signed link (handed out only to the guest and the team). */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const sig = q.get("sig") ?? "", account = q.get("a") ?? "";
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(id) || !uuid.test(account)) bad("Photo not found.", 404);
  const want = photoSig(id, account);
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) bad("Photo not found.", 404);
  const s = await tenantDb(account);
  const [p] = await s<{ mime: string; data: Buffer }[]>`select mime, data from photos where id = ${id}`;
  if (!p) bad("Photo not found.", 404);
  return new Response(new Uint8Array(p.data), {
    headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=86400", "Content-Security-Policy": "default-src 'none'" },
  });
});
