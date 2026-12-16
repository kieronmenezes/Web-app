import { handle, json, bad } from "@/lib/http";
import { requestByToken } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { payBooking } from "@/lib/site-booking";
import { mainOrigin } from "@/lib/domains";

export const dynamic = "force-dynamic";

/** The guest pays for their booking by card: returns the Stripe payment page (on the host's own Stripe account). */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const site = await liveSite(String(b.site ?? ""));
  const r = await requestByToken(String(b.token ?? ""));
  if (!site || !r || r.account_id !== site.account_id) bad("Booking not found.", 404);
  const origin = mainOrigin() || new URL(req.url).origin;
  return json({ url: await payBooking(r!, site!.settings, site!.handle, b.deposit === true, origin) });
});
