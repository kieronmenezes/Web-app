import { randomUUID } from "crypto";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { db } from "@/lib/db";
import { channelDb } from "@/lib/channels";
import { checkCalendar, pushCalendar, type CalendarCheck, type PushResult } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Send the change to Airbnb, Booking.com and Vrbo now (just these listings) and say how it went. */
async function sendNow(accountId: string, listings: string[]): Promise<PushResult> {
  return pushCalendar(accountId, undefined, listings).catch((e) => ({ closed: 0, opened: 0, failed: 1, error: (e as Error).message }));
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const addDay = (d: string) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

/** The listings of one of this account's homes (a Best Bookings listing group). */
async function homeListings(accountId: string, groupId: string) {
  if (!UUID.test(groupId)) bad("Home not found.", 404);
  const s = await db();
  const rows = await s<{ id: string }[]>`select p.id::text from properties p join home_groups g on g.id = p.home_group
    where g.id::text = ${groupId} and g.account_id = ${accountId} and p.account_id = ${accountId}`;
  if (!rows.length) bad("Home not found.", 404);
  return new Set(rows.map((r) => r.id));
}

/**
 * Block the nights picked on the timeline: each pick is one listing and one night. Consecutive nights on a listing
 * become one block. They're closed on that listing on Airbnb, Booking.com and Vrbo straight away (only open/closed
 * is sent, never prices or minimum stays).
 */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const ids = await homeListings(me.account_id, str(b.groupId, 40, "Home"));
  const picks: unknown = b.nights;
  if (!Array.isArray(picks) || !picks.length) bad("Tap the nights to block first.");
  if ((picks as unknown[]).length > 2000) bad("That's too many nights at once. Block them in smaller batches.");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const byListing = new Map<string, Set<string>>();
  for (const x of picks as { listingId?: unknown; night?: unknown }[]) {
    const l = String(x?.listingId ?? ""), n = String(x?.night ?? "");
    if (!ids.has(l)) bad("One of those listings isn't part of this home.");
    if (!DATE.test(n)) bad("Choose the nights again.");
    if (n < today) continue; // nights already gone
    (byListing.get(l) ?? byListing.set(l, new Set()).get(l)!).add(n);
  }
  const note = str(b.note, 80, "Reason", false) || "Blocked";
  const rows: Record<string, unknown>[] = [];
  for (const [l, set] of byListing) {
    const nights = [...set].sort();
    for (let i = 0; i < nights.length;) {
      let j = i; while (j + 1 < nights.length && nights[j + 1] === addDay(nights[j])) j++;
      rows.push({ property_id: l, channel: "direct", source: "manual", external_id: randomUUID(), check_in: nights[i], check_out: addDay(nights[j]), kind: "blocked", note });
      i = j + 1;
    }
  }
  if (!rows.length) bad("Those nights have already passed.");
  const t = await channelDb(me.account_id);
  await t`insert into bookings ${t(rows)}`;
  const sent = await sendNow(me.account_id, [...byListing.keys()]);
  // Read back what Repull and Airbnb now show for exactly these nights, and send any still open again.
  let check: CalendarCheck[] | null = null;
  if (!sent.off && !sent.failed) {
    const want = new Map([...byListing].map(([l, set]) => [l, [...set].sort()]));
    check = await checkCalendar(me.account_id, [...byListing.keys()], { resend: true, nights: want }).catch((e) => { console.error("block check failed", e); return null; });
  }
  return json({ ok: true, blocks: rows.length, sent, check }, 201);
});

/** Open a blocked stretch again on its listing. */
export const DELETE = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const ids = await homeListings(me.account_id, str(b.groupId, 40, "Home"));
  const id = str(b.id, 40, "Block");
  if (!UUID.test(id)) bad("Block not found.", 404);
  const t = await channelDb(me.account_id);
  const gone = await t<{ property_id: string }[]>`delete from bookings where id = ${id} and property_id = any(${[...ids]}) and source = 'manual' and kind = 'blocked' returning property_id::text`;
  if (!gone.length) bad("That block has already been removed.", 404);
  const sent = await sendNow(me.account_id, [gone[0].property_id]);
  return json({ ok: true, sent });
});
