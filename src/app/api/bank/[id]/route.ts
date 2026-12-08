import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { disconnect } from "@/lib/banking";

export const dynamic = "force-dynamic";

/** Disconnects a bank: we stop reading it and ask Enable Banking to close the access. */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Bank connection not found.", 404);
  await disconnect(me.account_id, id);
  return json({ ok: true });
});
