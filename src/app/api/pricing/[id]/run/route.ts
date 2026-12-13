import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { priceListing, pushPrices } from "@/lib/pricing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Update now": works this listing's prices out again and sends them, if switched on. */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Listing not found.", 404);
  const { nights } = await priceListing(me.account_id, id);
  let sent = 0, pushError: string | null = null;
  try { sent = (await pushPrices(me.account_id, id)).sent; } catch (e) { pushError = (e as Error).message; }
  return json({ priced: nights, sent, pushError });
});
