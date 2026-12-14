import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { setPayout } from "@/lib/finance";

export const dynamic = "force-dynamic";

/** { payout: 512.4 | null } - what the booking site actually paid for this booking. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  await setPayout(me.account_id, (await ctx.params).id, b.payout ?? null);
  return json({ ok: true });
});
