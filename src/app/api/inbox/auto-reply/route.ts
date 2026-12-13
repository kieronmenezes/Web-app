import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { requireInbox } from "@/lib/inbox";

export const dynamic = "force-dynamic";

/** Switch the instant reply to first enquiries on or off, or change its wording (admins). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  if (!me.is_admin) bad("Only an admin can change this.", 403);
  const b = await req.json().catch(() => ({}));
  const s = await db();
  if (typeof b.text === "string") {
    const text = b.text.trim().slice(0, 1000);
    if (text.length < 10) bad("The message is too short.");
    if (/https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.]+/i.test(text)) bad("Booking sites don't allow links or email addresses in messages.");
    await s`update accounts set auto_first_text = ${text} where id = ${me.account_id}`;
  }
  if (typeof b.on === "boolean")
    await s`update accounts set auto_first_reply = ${b.on}, auto_first_since = ${b.on ? s`now()` : s`auto_first_since`} where id = ${me.account_id}`;
  return json({ ok: true });
});
