import { handle, json, bad } from "@/lib/http";
import { quote, siteListing } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";

export const dynamic = "force-dynamic";

/** The price of a stay, or a plain reason it can't be booked. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const site = await liveSite(String(b.site ?? ""));
  if (!site) bad("This website isn't available.", 404);
  const l = await siteListing(site!.account_id, String(b.listing ?? ""));
  if (!l) bad("This home isn't available to book.", 404);
  return json(await quote(site!.account_id, l!.listing.id, String(b.checkIn ?? ""), String(b.checkOut ?? ""), Number(b.guests)));
});
