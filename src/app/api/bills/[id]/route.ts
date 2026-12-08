import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { saveAccount } from "@/lib/bills";

export const dynamic = "force-dynamic";

/** Changes a bill's details, or stops/restarts tracking it ({ active: false }). Admins only. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Bill not found.", 404);
  const b = await req.json().catch(() => ({}));
  await saveAccount(me.account_id, id, b);
  return json({ ok: true });
});
