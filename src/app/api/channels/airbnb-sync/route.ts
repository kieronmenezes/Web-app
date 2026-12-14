import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { airbnbSyncStatus } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Which Airbnb listings let TrustiHost change their calendar (Airbnb's per-listing sync setting). */
export const GET = handle(async () => {
  const me = await requireStaff();
  return json(await airbnbSyncStatus(me.account_id));
});
