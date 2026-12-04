import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { createLandlord, listLandlords } from "@/lib/landlords";

export const dynamic = "force-dynamic";

/** The host's landlords, and which homes each one owns. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json(await listLandlords(me.account_id));
});

export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  return json({ id: await createLandlord(me.account_id, await req.json().catch(() => ({}))) }, 201);
});
