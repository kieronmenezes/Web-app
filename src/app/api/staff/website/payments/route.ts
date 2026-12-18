import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { siteFor } from "@/lib/booking-site";
import { hostStripe, startHostStripe } from "@/lib/site-booking";
import { mainOrigin } from "@/lib/domains";
import { AGREEMENT_FIELDS, DEFAULT_AGREEMENT } from "@/lib/rental-agreement";

export const dynamic = "force-dynamic";

/** Card payments (the host's own Stripe account) and the rental agreement for the booking website. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json({ stripe: await hostStripe(me.account_id), standard: DEFAULT_AGREEMENT, fields: AGREEMENT_FIELDS });
});

/** Connect Stripe, or carry on setting it up: returns Stripe's page. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const site = await siteFor(me.account_id, me.account_name);
  const origin = mainOrigin() || new URL(req.url).origin;
  const b = await req.json().catch(() => ({}));
  const back = b?.from === "integrations" ? "/staff/integrations#stripe" : undefined;
  return json({ url: await startHostStripe(me.account_id, { email: site.settings.email || me.email, business: site.settings.name || me.account_name }, origin, back) });
});
