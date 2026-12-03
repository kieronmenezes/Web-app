import { requireStaff } from "@/lib/auth";
import { crewDb, isHostSide } from "@/lib/crew-messages";

export const dynamic = "force-dynamic";

/** A photo sent in a conversation. Only the host team and the cleaner in that conversation can see it. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  let me;
  try { me = await requireStaff(false, { cleaning: true }); } catch { return new Response("Sign in first", { status: 401 }); }
  const t = await crewDb(me.account_id);
  const [m] = await t<{ cleaner_id: string; photo: Buffer | null; photo_type: string | null }[]>`select cleaner_id, photo, photo_type from crew_messages where id = ${id}`;
  if (!m?.photo || (!isHostSide(me) && m.cleaner_id !== me.id)) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(m.photo), { headers: { "content-type": m.photo_type ?? "image/jpeg", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
}
