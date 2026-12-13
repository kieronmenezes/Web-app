import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { syncQuantity } from "@/lib/billing";
import { checkListings } from "@/lib/listing-review";
import { pushCalendarSoon } from "@/lib/repull";
import { createGroup } from "@/lib/best-bookings";

export const dynamic = "force-dynamic";

/** Group duplicate listings of one real home. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const id = await createGroup(me.account_id, await req.json().catch(() => ({})));
  await rebill(me.account_id);
  return json({ id }, 201);
});

/** Grouping changes what's billed as a duplicate: check the group straight away and update the subscription. */
async function rebill(accountId: string) {
  await checkListings(accountId, true).catch((e) => console.error("listing check failed", e));
  await syncQuantity(accountId);
  // Close (or reopen) the home's dates on its duplicate listings to match the new grouping.
  pushCalendarSoon(accountId);
}
