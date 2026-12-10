import { requireOwner } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { billingConfigured, chargingOn, publishableKey, requireCardFromFreeHosts, stripeDiagnosis } from "@/lib/billing";

export const dynamic = "force-dynamic";

const status = async () => ({ on: await chargingOn(), stripe: billingConfigured(), payForm: !!publishableKey(), diagnosis: stripeDiagnosis() });

/** For TrustiHost only: whether new hosts must add a card, and whether Stripe is set up. */
export const GET = handle(async () => {
  await requireOwner();
  return json(await status());
});

/** Asks every host still on a free account for a card. */
export const POST = handle(async (req: Request) => {
  await requireOwner();
  const body = await req.json().catch(() => ({}));
  if (body.action !== "require-all") bad("Unknown action.");
  const moved = await requireCardFromFreeHosts();
  return json({ ...(await status()), moved });
});
