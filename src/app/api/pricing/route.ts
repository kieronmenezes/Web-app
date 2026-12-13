import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { pricingOverview } from "@/lib/pricing";

export const dynamic = "force-dynamic";

/** Dynamic Pricing: every listing with its settings and the average price over the next 30 days. Admins only. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json({ listings: await pricingOverview(me.account_id) });
});
