import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { getAccount, setPaidCounts } from "@/lib/billing";
import { balanceRepull } from "@/lib/repull-slots";

export const dynamic = "force-dynamic";

/** Admin sets how many properties, rooms and duplicate listings they pay for. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true, { allowInactive: true });
  const a = await getAccount(me.account_id);
  if (!a || a.is_owner) bad("This account isn't billed.", 400);
  const body = await req.json().catch(() => ({}));
  const r = await setPaidCounts(a, body);
  // Paying for more (or fewer) listings switches them on (or off) on the booking-site connection straight away.
  const repull = await balanceRepull(a.id).catch((e) => { console.error("repull slots failed", e); return null; });
  return json({ ok: true, ...r, repull });
});
