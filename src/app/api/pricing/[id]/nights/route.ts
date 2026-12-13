import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { pushPrices, setManual } from "@/lib/pricing";

export const dynamic = "force-dynamic";

/** { nights: ["2027-01-02", ...], price: 140 } prices nights by hand; price null gives them back to Dynamic Pricing. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Listing not found.", 404);
  const b = await req.json().catch(() => ({}));
  const price = b.price === null || b.price === "" || b.price === undefined ? null : Number(b.price);
  await setManual(me.account_id, id, Array.isArray(b.nights) ? b.nights : [], price);
  let pushError: string | null = null;
  try { await pushPrices(me.account_id, id); } catch (e) { pushError = (e as Error).message; }
  return json({ ok: true, pushError });
});
