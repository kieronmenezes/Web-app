import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { deleteGroup, updateGroup } from "@/lib/best-bookings";

export const dynamic = "force-dynamic";

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  await updateGroup(me.account_id, (await ctx.params).id, await req.json().catch(() => ({})));
  return json({ ok: true });
});

/** Ungroup: the listings stay, they just aren't treated as one home any more. */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  await deleteGroup(me.account_id, (await ctx.params).id);
  return json({ ok: true });
});
