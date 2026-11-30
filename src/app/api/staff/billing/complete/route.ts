import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { completeCheckout, getAccount } from "@/lib/billing";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { allowInactive: true });
  const a = await getAccount(me.account_id);
  if (!a) bad("Account not found.", 404);
  const body = await req.json().catch(() => ({}));
  await completeCheckout(a, str(body.sessionId, 300, "Session"));
  return json({ ok: true });
});
