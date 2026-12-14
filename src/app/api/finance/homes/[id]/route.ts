import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { setRentDay } from "@/lib/finance";

export const dynamic = "force-dynamic";

/** { rentDay: 1-28 | null } - the day this home's monthly profit runs from (null follows its rent). */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  await setRentDay(me.account_id, (await ctx.params).id, b.rentDay ?? null);
  return json({ ok: true });
});
