import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { accountProperties, channelDb, syncFeed } from "@/lib/channels";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Sync now": re-read one connection, or all of this host's connections. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const body = await req.json().catch(() => ({}));
  const props = await accountProperties(me.account_id);
  const t = await channelDb(me.account_id);
  const feeds = props.length ? await t<{ id: string }[]>`select id from calendar_feeds where property_id = any(${props.map((p) => p.id)}) ${body.feedId ? t`and id = ${String(body.feedId)}` : t``} order by last_synced_at nulls first limit 40` : [];
  if (body.feedId && !feeds.length) bad("Connection not found.", 404);
  for (const f of feeds) await syncFeed(me.account_id, f.id);
  return json({ synced: feeds.length });
});
