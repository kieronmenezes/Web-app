import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { plans } from "@/lib/best-bookings";
import { getAccount } from "@/lib/billing";
import { repullConfigured } from "@/lib/repull";

export const dynamic = "force-dynamic";

/** For each home (its duplicate listings grouped together): which stays to keep and which to pass on. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const a = await getAccount(me.account_id);
  // Whether booked dates are being closed on the duplicate listings (needs Repull, and the host allowing calendar changes).
  const autoClose = a?.repull_push_calendar !== false && repullConfigured(a);
  return json({ ...(await plans(me.account_id)), autoClose });
});
