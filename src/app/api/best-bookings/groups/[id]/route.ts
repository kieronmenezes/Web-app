import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { syncQuantity } from "@/lib/billing";
import { checkListings } from "@/lib/listing-review";
import { pushCalendarSoon } from "@/lib/repull";
import { deleteGroup, updateGroup } from "@/lib/best-bookings";

export const dynamic = "force-dynamic";

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  await updateGroup(me.account_id, (await ctx.params).id, await req.json().catch(() => ({})));
  await rebill(me.account_id);
  return json({ ok: true });
});

/** Ungroup: the listings stay, they just aren't treated as one home any more. */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  await deleteGroup(me.account_id, (await ctx.params).id);
  await rebill(me.account_id);
  return json({ ok: true });
});

/** Grouping changes what's billed as a duplicate: check the group straight away and update the subscription. */
async function rebill(accountId: string) {
  await checkListings(accountId, true).catch((e) => console.error("listing check failed", e));
  await syncQuantity(accountId);
  // Close (or reopen) the home's dates on its duplicate listings to match the new grouping.
  pushCalendarSoon(accountId);
}
