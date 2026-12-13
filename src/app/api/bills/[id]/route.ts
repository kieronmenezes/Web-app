import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { saveAccount } from "@/lib/bills";
import { undoAmountChange } from "@/lib/banking";

export const dynamic = "force-dynamic";

/** Changes a bill's details, or stops/restarts tracking it ({ active: false }). Admins only. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Bill not found.", 404);
  const b = await req.json().catch(() => ({}));
  // Undo an automatic change to the usual amount (learned from the bank).
  if (typeof b.undoChange === "string") {
    if (!/^[0-9a-f-]{36}$/i.test(b.undoChange)) bad("Change not found.", 404);
    await undoAmountChange(me.account_id, id, b.undoChange);
    return json({ ok: true });
  }
  await saveAccount(me.account_id, id, b);
  return json({ ok: true });
});
