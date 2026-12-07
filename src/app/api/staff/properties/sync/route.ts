import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { syncRepull } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** "Import from Airbnb": listings, bookings and calendar from Repull. Photos are then copied with /sync/photos. Admins only. */
export const POST = handle(async () => {
  const me = await requireStaff(true);
  return json(await syncRepull(me.account_id));
});
