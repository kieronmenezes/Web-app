import { requireOwner } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { billingConfigured, chargingOn, publishableKey, setCharging } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** For TrustiHost only: whether new sign-ups are charged, and whether Stripe is set up. */
export const GET = handle(async () => {
  await requireOwner();
  return json({ on: await chargingOn(), stripe: billingConfigured(), payForm: !!publishableKey() });
});

export const PUT = handle(async (req: Request) => {
  await requireOwner();
  const body = await req.json().catch(() => ({}));
  await setCharging(body.on === true);
  return json({ on: await chargingOn(), stripe: billingConfigured(), payForm: !!publishableKey() });
});
