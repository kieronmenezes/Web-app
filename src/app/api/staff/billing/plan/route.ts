import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { choosePackage, getAccount } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Admin picks a package (and monthly or yearly before a subscription is running). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true, { allowInactive: true });
  const a = await getAccount(me.account_id);
  if (!a || a.is_owner) bad("This account isn't billed.", 400);
  const body = await req.json().catch(() => ({}));
  await choosePackage(a, str(body.plan, 20, "Package"), body.billing);
  return json({ ok: true });
});
