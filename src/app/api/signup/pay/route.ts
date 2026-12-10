import { handle, json, bad } from "@/lib/http";
import { getAccount, originOf, publishableKey, startCheckout } from "@/lib/billing";
import { accountFromPayToken } from "@/lib/signup-pay";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Step 2 of sign-up: the card form for the account just created. Returns Stripe's form for our page, or a link to Stripe's page. */
export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const id = await accountFromPayToken(body.token);
  const a = await getAccount(id);
  if (!a) bad("Account not found.", 404);
  const s = await db();
  const [t] = await s<{ email: string }[]>`select email from technicians where account_id = ${a.id} and is_admin order by created_at limit 1`;
  const pk = publishableKey();
  if (body.embedded !== false && pk) {
    const { clientSecret } = await startCheckout(a, t?.email ?? "", originOf(req), true, "signup");
    return json({ clientSecret, publishableKey: pk });
  }
  const { url } = await startCheckout(a, t?.email ?? "", originOf(req), false, "signup");
  return json({ url });
});
