import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { createGroup } from "@/lib/best-bookings";

export const dynamic = "force-dynamic";

/** Group duplicate listings of one real home. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  return json({ id: await createGroup(me.account_id, await req.json().catch(() => ({}))) }, 201);
});
