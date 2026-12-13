import { randomUUID } from "crypto";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { db } from "@/lib/db";
import { channelDb } from "@/lib/channels";
import { pushCalendarSoon } from "@/lib/repull";

export const dynamic = "force-dynamic";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The listings of one of this account's homes (a Best Bookings listing group). */
async function homeListings(accountId: string, groupId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) bad("Home not found.", 404);
  const s = await db();
  const rows = await s<{ id: string }[]>`select p.id::text from properties p join home_groups g on g.id = p.home_group
    where g.id::text = ${groupId} and g.account_id = ${accountId} and p.account_id = ${accountId}`;
  if (!rows.length) bad("Home not found.", 404);
  return rows.map((r) => r.id);
}

function dates(b: Record<string, unknown>) {
  const from = str(b.from, 10, "From"), to = str(b.to, 10, "To");
  if (!DATE.test(from) || !DATE.test(to)) bad("Choose the dates.");
  if (to <= from) bad("The last night must be on or after the first night.");
  return { from, to };
}

/**
 * Block dates for the whole home: a block is added on every listing of the home, and the nights are closed on
 * Airbnb, Booking.com and Vrbo straight away (only open/closed is sent, never prices or minimum stays).
 */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const ids = await homeListings(me.account_id, str(b.groupId, 40, "Home"));
  const { from, to } = dates(b);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  if (to <= today) bad("Those dates have already passed.");
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 366) bad("Block up to a year at a time.");
  const note = str(b.note, 80, "Reason", false) || "Blocked";
  const t = await channelDb(me.account_id);
  await t`insert into bookings ${t(ids.map((id) => ({ property_id: id, channel: "direct", source: "manual", external_id: randomUUID(), check_in: from, check_out: to, kind: "blocked", note })))}`;
  pushCalendarSoon(me.account_id);
  return json({ ok: true }, 201);
});

/** Open blocked dates again: removes that block from every listing of the home. */
export const DELETE = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const ids = await homeListings(me.account_id, str(b.groupId, 40, "Home"));
  const { from, to } = dates(b);
  const note = str(b.note, 80, "Reason", false) || "Blocked";
  const t = await channelDb(me.account_id);
  const gone = await t`delete from bookings where property_id = any(${ids}) and source = 'manual' and kind = 'blocked'
    and check_in = ${from} and check_out = ${to} and coalesce(note, 'Blocked') = ${note} returning id`;
  if (!gone.length) bad("That block has already been removed.", 404);
  pushCalendarSoon(me.account_id);
  return json({ ok: true });
});
