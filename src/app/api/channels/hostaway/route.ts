import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { getAccount } from "@/lib/billing";
import { accessToken, hostawayConfigured, hostawayCreds } from "@/lib/hostaway";
import { importHostawayReservations } from "@/lib/channels";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Pull current and upcoming reservations (guest names, channels, prices) from Hostaway. */
export const POST = handle(async () => {
  const me = await requireStaff(true);
  const a = await getAccount(me.account_id);
  if (!hostawayConfigured(a)) bad("Connect Hostaway on the Properties page first.");
  return json(await importHostawayReservations(me.account_id, await accessToken(hostawayCreds(a))));
});
