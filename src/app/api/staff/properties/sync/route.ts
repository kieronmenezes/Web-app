import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { syncHostaway } from "@/lib/hostaway";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = handle(async () => {
  const me = await requireStaff(true);
  return json(await syncHostaway(me.account_id));
});
