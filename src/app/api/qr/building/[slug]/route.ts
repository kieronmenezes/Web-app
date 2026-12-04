import QRCode from "qrcode";
import { db } from "@/lib/db";
import { handle, bad } from "@/lib/http";
import { rootDomain, siteOrigin } from "@/lib/domains";

export const dynamic = "force-dynamic";

/** PNG QR code for a whole building: it opens a page where the guest taps their room. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const { slug } = await ctx.params;
  const s = await db();
  const [b] = await s<{ slug: string; subdomain: string | null }[]>`select b.slug, a.subdomain from buildings b join accounts a on a.id = b.account_id where b.slug = ${slug}`;
  if (!b) bad("Building not found.", 404);
  const origin = rootDomain() && b.subdomain ? siteOrigin(b.subdomain) : (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, "");
  const png = await QRCode.toBuffer(`${origin}/b/${slug}`, { width: 900, margin: 2, errorCorrectionLevel: "M" });
  const download = new URL(req.url).searchParams.has("download");
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600", ...(download ? { "Content-Disposition": `attachment; filename="trustihost-qr-${slug}.png"` } : {}) },
  });
});
