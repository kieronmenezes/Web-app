import QRCode from "qrcode";
import { db } from "@/lib/db";
import { handle, bad } from "@/lib/http";

export const dynamic = "force-dynamic";

/** PNG QR code that opens the report page for a property. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const { slug } = await ctx.params;
  const s = await db();
  const [p] = await s`select slug from properties where slug = ${slug}`;
  if (!p) bad("Property not found.", 404);
  const origin = (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, "");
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
