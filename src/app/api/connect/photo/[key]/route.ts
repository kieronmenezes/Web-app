import { cdb } from "@/lib/connect";

export const dynamic = "force-dynamic";

/** A host's profile photo. The key is random and changes on every upload, so it can be cached for good. */
export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  if (!/^[0-9a-f]{24}$/.test(key)) return new Response("Not found", { status: 404 });
  const s = await cdb();
  const [p] = await s<{ photo: Buffer; photo_type: string }[]>`select photo, photo_type from connect_profiles where photo_key = ${key} and not suspended`;
  if (!p?.photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(p.photo), { headers: {
    "content-type": p.photo_type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  } });
}
