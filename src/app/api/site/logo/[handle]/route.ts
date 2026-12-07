import { sdb } from "@/lib/booking-site";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ handle: string }> }) {
  const { handle } = await ctx.params;
  if (!/^[a-z0-9-]{2,60}$/.test(handle)) return new Response("Not found", { status: 404 });
  const s = await sdb();
  const [r] = await s<{ logo: Buffer | null; logo_type: string | null }[]>`select logo, logo_type from booking_sites where handle = ${handle}`;
  if (!r?.logo || !r.logo_type) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.logo), { headers: { "content-type": r.logo_type, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
}
