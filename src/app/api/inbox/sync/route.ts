import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { inboxDb, syncInbox } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** "Refresh": pull the latest conversations and messages from Repull now. `?deep=1` reads further back (up to 500 conversations).
 * `?full=1` is "Check all messages": re-reads every conversation with activity in the last 45 days and reports what's where. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const q = new URL(req.url).searchParams;
  if (q.get("full") === "1") {
    if (!me.is_owner) return json({ error: "Only the TrustiHost team can run a full check." }, 403);
    const r = await syncInbox(me.account_id, 40, true);
    const t = await inboxDb(me.account_id);
    const [c] = await t<{ inbox: number; archived: number }[]>`
      select count(*) filter (where not archived)::int as inbox, count(*) filter (where archived)::int as archived
      from inbox_threads where source = 'repull' and last_message_at is not null`;
    return json({ ...r, inbox: c.inbox, archived: c.archived });
  }
  return json(await syncInbox(me.account_id, q.get("deep") === "1" ? 5 : 1));
});
