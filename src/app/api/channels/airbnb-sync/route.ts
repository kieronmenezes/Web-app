import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { airbnbSyncStatus, connectAirbnbSync } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Which Airbnb listings let TrustiHost change their calendar (Airbnb's per-listing sync setting). */
export const GET = handle(async () => {
  const me = await requireStaff();
  return json(await airbnbSyncStatus(me.account_id));
});

/** TrustiHost team only: switch Airbnb sync on for a listing Airbnb has as not connected. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  if (!me.is_owner) bad("Only the TrustiHost team can do this.", 403);
  const b = await req.json().catch(() => ({})) as { rid?: unknown };
  if (typeof b.rid !== "string" || !b.rid) bad("Which listing?");
  await connectAirbnbSync(me.account_id, b.rid as string);
  return json(await airbnbSyncStatus(me.account_id));
});
