import { fillProfile, looksLikeImage, pdb, rawProfile } from "@/lib/property-profile-server";

export const dynamic = "force-dynamic";

/** A photo of a home. Keys are random and never reused, so the photo can be cached for good. */
/** `?w=160` returns a small copy (for thumbnails). A photo that can't be opened is marked broken and left out from then on. */
export async function GET(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  if (!/^[0-9a-f]{24}$/.test(key)) return new Response("Not found", { status: 404 });
  const s = await pdb();
  const [p] = await s<{ data: Buffer; type: string; source: string | null; property_id: string }[]>`select data, type, source, property_id from property_photos where key = ${key}`;
  if (!p) return new Response("Not found", { status: 404 });
  const broken = async () => {
    try {
      if (p.source?.startsWith("repull:")) {
        // Copied from the booking site: remove it so the next sync copies it again.
        await s`delete from property_photos where key = ${key}`;
        const meta = (await rawProfile(p.property_id)).repull as { imported?: string[]; tries?: Record<string, number> } | undefined;
        const id = p.source.slice(7);
        if (meta?.imported) { meta.imported = meta.imported.filter((x) => String(x) !== id); if (meta.tries) delete meta.tries[id]; await fillProfile(p.property_id, {}, { repull: meta }); }
      } else await s`update property_photos set broken = true where key = ${key}`;
    } catch (e) { console.error("marking a broken photo failed", key, e); }
    return new Response("Not found", { status: 404 });
  };
  if (!looksLikeImage(p.data)) return broken();
  let body = new Uint8Array(p.data), type = p.type;
  const w = Number(new URL(req.url).searchParams.get("w"));
  if (Number.isFinite(w) && w >= 40 && w <= 1600) {
    try {
      const sharp = (await import("sharp")).default;
      body = new Uint8Array(await sharp(p.data).rotate().resize({ width: Math.round(w), height: Math.round(w), fit: "cover", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer());
      type = "image/jpeg";
    } catch (e) {
      if (/unsupported image format|corrupt|premature end|bad seek|input buffer/i.test((e as Error).message)) return broken();
      // sharp unavailable: send the full photo instead
    }
  }
  return new Response(body, { headers: {
    "content-type": type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  } });
}
