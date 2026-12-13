import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { listingInsight } from "@/lib/pricing";

export const dynamic = "force-dynamic";

/** What Dynamic Pricing knows about a listing: its details, area, similar homes nearby and big events. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Listing not found.", 404);
  return json(await listingInsight(me.account_id, id));
});
