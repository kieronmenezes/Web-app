import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { bankActivity, dismissPayment, linkPayment, unlinkPayment } from "@/lib/banking";

export const dynamic = "force-dynamic";
const ID = /^[0-9a-f-]{36}$/i;

/** Bills → Bank: the month's payments out of the connected accounts, and why unpaid bills aren't green yet. Admins only. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const m = new URL(req.url).searchParams.get("m") ?? "";
  if (!/^\d{4}-\d{2}$/.test(m)) bad("Pick a month.", 400);
  return json(await bankActivity(me.account_id, m));
});

/** Match a payment to a bill, undo a match, or mark a payment as not a bill. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = (await req.json().catch(() => ({}))) as { action?: string; tx?: string; bill?: string; on?: boolean };
  if (!b.tx || !ID.test(b.tx)) bad("Payment not found.", 404);
  if (b.action === "link") {
    if (!b.bill || !ID.test(b.bill)) bad("Pick a bill.", 400);
    return json(await linkPayment(me.account_id, b.tx!, b.bill!));
  }
  if (b.action === "unlink") { await unlinkPayment(me.account_id, b.tx!); return json({ ok: true }); }
  if (b.action === "dismiss") { await dismissPayment(me.account_id, b.tx!, b.on !== false); return json({ ok: true }); }
  bad("Unknown action.", 400);
});
