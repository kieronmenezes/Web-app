import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { syncReviews } from "@/lib/reviews";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Refresh": fetch the latest reviews now. */
export const POST = handle(async () => {
  const me = await requireStaff();
  return json(await syncReviews(me.account_id, 3));
});
