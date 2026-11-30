import { db } from "@/lib/db";
import { handle, json, bad } from "@/lib/http";
import { blobAccess, videosConfigured } from "@/lib/videos";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const { slug } = await ctx.params;
  const s = await db();
  const rows = await s`select id, name, slug, city from properties where slug = ${slug} and active`;
  if (!rows[0]) bad("We couldn't find that property. Scan the QR code again or choose your property from the list.", 404);
  return json({ property: rows[0], videos: videosConfigured() ? { access: blobAccess() } : null });
});
