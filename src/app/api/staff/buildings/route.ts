import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { accountBuildings } from "@/lib/buildings";

export const dynamic = "force-dynamic";

/** The account's buildings (from its room listings), each with one QR code link and stay code. */
export const GET = handle(async () => {
  const me = await requireStaff();
  return json({ buildings: await accountBuildings(me.account_id) });
});
