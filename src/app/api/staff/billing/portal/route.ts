import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { getAccount, originOf, portalUrl } from "@/lib/billing";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true, { allowInactive: true });
  const a = await getAccount(me.account_id);
  if (!a) bad("Account not found.", 404);
  return json({ url: await portalUrl(a, originOf(req)) });
});
