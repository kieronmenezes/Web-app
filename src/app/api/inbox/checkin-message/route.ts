import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { requireInbox, CHECKIN_TIMES } from "@/lib/inbox";

export const dynamic = "force-dynamic";

/** Switch the check-in message (with the property's repair link) on or off, change its wording or its time (admins). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  if (!me.is_admin) bad("Only an admin can change this.", 403);
  const b = await req.json().catch(() => ({}));
  const s = await db();
  if (typeof b.text === "string") {
    const text = b.text.trim().slice(0, 1000);
    if (text.length < 10) bad("The message is too short.");
    if (!text.includes("{link}")) bad("Keep {link} in the message: it's where the repair link goes.");
    if (/https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.]+/i.test(text.replace(/\{link\}/g, ""))) bad("Booking sites don't allow other links or email addresses in messages.");
    await s`update accounts set checkin_msg_text = ${text} where id = ${me.account_id}`;
  }
  if (typeof b.at === "string") {
    if (!CHECKIN_TIMES.includes(b.at)) bad("Choose a time from the list.");
    await s`update accounts set checkin_msg_at = ${b.at} where id = ${me.account_id}`;
  }
  if (typeof b.on === "boolean")
    await s`update accounts set checkin_msg = ${b.on}, checkin_msg_since = ${b.on ? s`now()` : s`checkin_msg_since`} where id = ${me.account_id}`;
  return json({ ok: true });
});
