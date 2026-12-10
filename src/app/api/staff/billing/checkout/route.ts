import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { getAccount, originOf, publishableKey, startCheckout } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Starts the subscription (first payment now). Returns a payment form for our own page when possible, otherwise a link to Stripe's page. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true, { allowInactive: true });
  const a = await getAccount(me.account_id);
  if (!a) bad("Account not found.", 404);
  const body = await req.json().catch(() => ({}));
  const pk = publishableKey();
  if (body.embedded && pk) {
    const { clientSecret } = await startCheckout(a, me.email, originOf(req), true);
    return json({ clientSecret, publishableKey: pk });
  }
  const { url } = await startCheckout(a, me.email, originOf(req));
  return json({ url });
});
