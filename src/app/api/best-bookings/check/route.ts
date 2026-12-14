import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { db } from "@/lib/db";
import { checkCalendar } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Checks every night TrustiHost has closed on this home's listings against Repull and Airbnb, and sends any still open again. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const groupId = str(b.groupId, 40, "Home");
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) bad("Home not found.", 404);
  const s = await db();
  const rows = await s<{ id: string }[]>`select p.id::text from properties p join home_groups g on g.id = p.home_group
    where g.id::text = ${groupId} and g.account_id = ${me.account_id} and p.account_id = ${me.account_id}`;
  if (!rows.length) bad("Home not found.", 404);
  return json({ check: await checkCalendar(me.account_id, rows.map((r) => r.id), { resend: true }) });
});
