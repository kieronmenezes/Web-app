import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { saveFees } from "@/lib/finance";

export const dynamic = "force-dynamic";

/** { airbnb: 15.5, booking: 15, ... } - the % each booking site keeps from what guests pay. */
export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await saveFees(me.account_id, await req.json().catch(() => ({})));
  return json({ ok: true });
});
