import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { changePlan, getAccount } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Admin switches package (Pro ⇄ Complete). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true, { allowInactive: true });
  const a = await getAccount(me.account_id);
  if (!a || a.is_owner) bad("This account isn't billed.", 400);
  const body = await req.json().catch(() => ({}));
  await changePlan(a, str(body.plan, 20, "Package"));
  return json({ ok: true });
});
