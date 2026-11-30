import QRCode from "qrcode";
import { db } from "@/lib/db";
import { handle, bad } from "@/lib/http";
import { rootDomain, siteOrigin } from "@/lib/domains";

export const dynamic = "force-dynamic";

/** PNG QR code that opens the report page for a property. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const { slug } = await ctx.params;
  const s = await db();
  const [p] = await s<{ slug: string; subdomain: string | null }[]>`select p.slug, a.subdomain from properties p join accounts a on a.id = p.account_id where p.slug = ${slug}`;
  if (!p) bad("Property not found.", 404);
  const origin = rootDomain() && p.subdomain ? siteOrigin(p.subdomain) : (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, "");
  const png = await QRCode.toBuffer(`${origin}/p/${slug}`, { width: 900, margin: 2, errorCorrectionLevel: "M" });
  const download = new URL(req.url).searchParams.has("download");
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=3600",
      ...(download ? { "Content-Disposition": `attachment; filename="trustihost-qr-${slug}.png"` } : {}),
    },
  });
});
