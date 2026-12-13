import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { dismissSuggestion } from "@/lib/banking";

export const dynamic = "force-dynamic";

/** "Not a bill": stops suggesting this direct debit. Admins only. */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Not found.", 404);
  await dismissSuggestion(me.account_id, id);
  return json({ ok: true });
});
