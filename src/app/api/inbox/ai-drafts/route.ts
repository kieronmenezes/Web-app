import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { requireInbox } from "@/lib/inbox";

export const dynamic = "force-dynamic";

/** Switch AI reply drafts on or off for the whole account (admins). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  if (!me.is_admin) bad("Only an admin can change this.", 403);
  const b = await req.json().catch(() => ({}));
  if (typeof b.on !== "boolean") bad("Say on or off.");
  const s = await db();
  await s`update accounts set ai_drafts = ${b.on} where id = ${me.account_id}`;
  return json({ ok: true, on: b.on });
});
