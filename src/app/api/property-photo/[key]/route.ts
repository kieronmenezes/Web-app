import { pdb } from "@/lib/property-profile-server";

export const dynamic = "force-dynamic";

/** A photo of a home. Keys are random and never reused, so the photo can be cached for good. */
export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  if (!/^[0-9a-f]{24}$/.test(key)) return new Response("Not found", { status: 404 });
  const s = await pdb();
  const [p] = await s<{ data: Buffer; type: string }[]>`select data, type from property_photos where key = ${key}`;
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(p.data), { headers: {
    "content-type": p.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  } });
}
