import { handle, json } from "@/lib/http";
import { currentLandlord, landlordStays, refreshLandlordSession } from "@/lib/landlords";

export const dynamic = "force-dynamic";

/** The signed-in landlord, their homes and stays. Null (not an error) when signed out, so the page can show the sign-in form. */
export const GET = handle(async (req: Request) => {
  const l = await currentLandlord();
  if (!l) return json({ me: null });
  await refreshLandlordSession(l.id, req);
  const { homes, stays } = await landlordStays(l);
  return json({ me: { name: l.name, email: l.email, host: l.host, fee_percent: l.fee_percent, currency: l.currency, see_cleaning: l.see_cleaning, see_maintenance: l.see_maintenance }, homes, stays });
});
