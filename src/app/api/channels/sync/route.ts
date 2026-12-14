import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { accountProperties, channelDb, syncFeed } from "@/lib/channels";
import { getAccount } from "@/lib/billing";
import { repullConfigured, syncRepull } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** "Sync now": re-read the booking sites (bookings, calendar, blocked nights) and every calendar link. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const body = await req.json().catch(() => ({}));
  const props = await accountProperties(me.account_id);
  const t = await channelDb(me.account_id);
  const feeds = props.length ? await t<{ id: string }[]>`select id from calendar_feeds where property_id = any(${props.map((p) => p.id)}) ${body.feedId ? t`and id = ${String(body.feedId)}` : t``} order by last_synced_at nulls first limit 40` : [];
  if (body.feedId && !feeds.length) bad("Connection not found.", 404);
  let sites: { imported: number; blocked: number; where: { propertyId: string; name: string; nights: number; first: string }[] } | null = null, sitesError: string | null = null;
  if (!body.feedId && repullConfigured(await getAccount(me.account_id))) {
    try { const r = await syncRepull(me.account_id); sites = { imported: r.imported, blocked: r.blocked, where: (r.blockedWhere ?? []).slice(0, 60) }; }
    catch (e) { sitesError = (e as Error).message; }
  }
  for (const f of feeds) await syncFeed(me.account_id, f.id);
  return json({ synced: feeds.length, sites, sitesError });
});
