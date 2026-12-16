import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { addWaiting, balanceRepull, chooseLive, liveListings, removeListing, waitingListings } from "@/lib/repull-slots";
import { db } from "@/lib/db";
import { getAccount, monthlyEquivalent, paidForBookingSites, setPaidCounts } from "@/lib/billing";
import { importNewListings, syncListings, repullCred } from "@/lib/repull";
import { gbp } from "@/lib/plans";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Which listings are live on the booking sites under the host's TrustiHost plan. Admins only. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const a = await getAccount(me.account_id);
  // What one more listing costs a month, so the host can add a paused listing to their plan in one tap.
  const addPrice = a && !a.is_owner && paidForBookingSites(a) ? gbp(Math.round(monthlyEquivalent(a))) : null;
  return json({ ...(await liveListings(me.account_id)), addPrice, waiting: await waitingListings(me.account_id).catch(() => []) });
});

/** { id, choice: "on" | "off" | null }: the host picks which listings stay live. Repull follows straight away. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const choice = b.choice === "on" || b.choice === "off" ? b.choice : null;
  // Look for listings just created on Airbnb / Booking.com / Vrbo, now.
  if (b.action === "import") return json({ ok: true, ...(await importNewListings(me.account_id)) });
  // After an import: bring the new listings into TrustiHost (photos, details) and apply the plan.
  if (b.action === "refresh") {
    const key = await repullCred(await getAccount(me.account_id));
    if (key) await syncListings(me.account_id, key).catch((e) => console.error("listings refresh failed", e));
    await balanceRepull(me.account_id).catch(() => null);
    return json({ ok: true, ...(await liveListings(me.account_id)), waiting: await waitingListings(me.account_id).catch(() => []) });
  }
  // Add one listing that's on the booking site but not in TrustiHost yet.
  if (b.action === "add-waiting" && typeof b.id === "string") {
    try { await addWaiting(me.account_id, b.id); }
    catch (e) { const err = e as Error & { status?: number }; if (err.status === 400) bad(err.message); throw e; }
    return json({ ok: true, ...(await liveListings(me.account_id)), waiting: await waitingListings(me.account_id).catch(() => []) });
  }
  if (typeof b.id !== "string") bad("Unknown listing.");
  if (b.remove === true) {
    // Take a listing off: switched off on every booking site, hidden in TrustiHost (its past bookings are kept), and one
    // fewer listing on the bill. Billing counts listings active in TrustiHost, so the bill follows.
    try { await removeListing(me.account_id, b.id); }
    catch (e) { const err = e as Error & { status?: number }; if (err.status === 400) bad(err.message); throw e; }
    const a = await getAccount(me.account_id);
    let lowered = false;
    if (a && !a.is_owner && paidForBookingSites(a) && (a.paid_homes ?? 0) > 1) {
      await setPaidCounts(a, { homes: (a.paid_homes ?? 1) - 1, rooms: a.paid_rooms ?? 0, dups: a.paid_dups ?? 0 });
      lowered = true;
    }
    return json({ ok: true, removed: true, lowered, ...(await liveListings(me.account_id)), waiting: await waitingListings(me.account_id).catch(() => []) });
  }
  if (b.add === true) {
    // Add this listing to the plan: one more listing is paid for (the part-month is charged now), then it goes live.
    const a = await getAccount(me.account_id);
    if (!a || a.is_owner) bad("This account isn't billed.");
    if (!paidForBookingSites(a!)) bad("Your subscription isn't active. Restart it in Billing first.", 402);
    await setPaidCounts(a!, { homes: Math.max(1, a!.paid_homes ?? 0) + 1, rooms: a!.paid_rooms ?? 0, dups: a!.paid_dups ?? 0 });
    await (await db())`update properties set active = true where account_id = ${me.account_id} and repull_id = ${b.id}`;
    await chooseLive(me.account_id, b.id, "on").catch(() => balanceRepull(me.account_id));
    return json({ ok: true, added: true, ...(await liveListings(me.account_id)) });
  }
  // The plan limit is checked first; the listing only goes live in TrustiHost once that passes.
  let r: Awaited<ReturnType<typeof chooseLive>>;
  try { r = await chooseLive(me.account_id, b.id, choice); }
  catch (e) { const err = e as Error & { status?: number }; if (err.status === 400) bad(err.message); throw e; }
  if (choice === "on") await (await db())`update properties set active = true where account_id = ${me.account_id} and repull_id = ${b.id}`;
  return json({ ok: true, result: r!, ...(await liveListings(me.account_id)) });
});
