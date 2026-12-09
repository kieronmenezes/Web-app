import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { plans } from "@/lib/best-bookings";

export const dynamic = "force-dynamic";

/** For each home (its duplicate listings grouped together): which stays to keep and which to pass on. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json(await plans(me.account_id));
});
