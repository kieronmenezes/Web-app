import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { balanceRepull, chooseLive, liveListings } from "@/lib/repull-slots";
import { getAccount, monthlyEquivalent, paidForBookingSites, setPaidCounts } from "@/lib/billing";
import { gbp } from "@/lib/plans";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Which listings are live on the booking sites under the host's TrustiHost plan. Admins only. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const a = await getAccount(me.account_id);
  // What one more listing costs a month, so the host can add a paused listing to their plan in one tap.
  const addPrice = a && !a.is_owner && paidForBookingSites(a) ? gbp(Math.round(monthlyEquivalent(a))) : null;
  return json({ ...(await liveListings(me.account_id)), addPrice });
});

/** { id, choice: "on" | "off" | null }: the host picks which listings stay live. Repull follows straight away. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const choice = b.choice === "on" || b.choice === "off" ? b.choice : null;
  if (typeof b.id !== "string") bad("Unknown listing.");
  if (b.add === true) {
    // Add this listing to the plan: one more listing is paid for (the part-month is charged now), then it goes live.
    const a = await getAccount(me.account_id);
    if (!a || a.is_owner) bad("This account isn't billed.");
    if (!paidForBookingSites(a!)) bad("Your subscription isn't active. Restart it in Billing first.", 402);
    await setPaidCounts(a!, { homes: Math.max(1, a!.paid_homes ?? 0) + 1, rooms: a!.paid_rooms ?? 0, dups: a!.paid_dups ?? 0 });
    await chooseLive(me.account_id, b.id, "on").catch(() => balanceRepull(me.account_id));
    return json({ ok: true, added: true, ...(await liveListings(me.account_id)) });
  }
  try { const r = await chooseLive(me.account_id, b.id, choice); return json({ ok: true, result: r, ...(await liveListings(me.account_id)) }); }
  catch (e) { const err = e as Error & { status?: number }; if (err.status === 400) bad(err.message); throw e; }
});
