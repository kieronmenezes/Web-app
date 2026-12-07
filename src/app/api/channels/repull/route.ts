import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { getAccount, originOf } from "@/lib/billing";
import { connectSession, disconnectProvider, removeRepull, repullConfigured, repullConnections, repullFromEnv, saveRepullKey, syncRepull } from "@/lib/repull";
import { accountProperties, channelDb } from "@/lib/channels";
import { inboxDb } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Repull status for the Channel Manager: is it set up, which booking sites are linked, when it last synced. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const a = await getAccount(me.account_id);
  if (!repullConfigured(a)) return json({ configured: false });
  let connections: Awaited<ReturnType<typeof repullConnections>> = [], problem: string | null = null;
  try { connections = await repullConnections(me.account_id); } catch (e) { problem = (e as Error).message; }
  return json({
    configured: true, fromEnv: repullFromEnv(a), connections, problem: problem ?? a!.repull_error,
    syncedAt: a!.repull_synced_at, live: !!a!.repull_webhook_id, stats: await stats(me.account_id).catch(() => null),
  });
});

/** Save or remove the key, open Repull's sign-in page for a booking site, disconnect one, or sync now. Admins only. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  switch (b.action) {
    case "save-key": await saveRepullKey(me.account_id, String(b.key ?? "").trim()); return json({ ok: true, sync: await syncRepull(me.account_id).catch((e) => ({ error: (e as Error).message })) });
    case "remove-key": await removeRepull(me.account_id); return json({ ok: true });
    case "connect": {
      const provider = typeof b.provider === "string" && /^[a-z0-9._-]{2,40}$/.test(b.provider) ? b.provider : undefined;
      return json({ url: await connectSession(me.account_id, `${originOf(req)}/staff/integrations?repull=back`, provider) });
    }
    case "disconnect": await disconnectProvider(me.account_id, String(b.provider ?? "")); return json({ ok: true });
    case "sync": return json(await syncRepull(me.account_id));
    default: bad("Unknown action.");
  }
});

/** What has come in through Repull, for the Integrations page. Each figure is best-effort. */
async function stats(accountId: string) {
  const props = await accountProperties(accountId);
  const ids = props.filter((p) => p.repull_id).map((p) => p.id);
  const out = { listings: props.length, linked: ids.length, bookings: 0, blockedNights: 0, closedNights: 0, conversations: 0, unread: 0, inboxAt: null as Date | null };
  if (!ids.length) return out;
  const t = await channelDb(accountId);
  const [b] = await t<{ bookings: number; blocked: number }[]>`select
      count(*) filter (where kind = 'booking')::int as bookings,
      coalesce(sum(check_out - greatest(check_in, current_date)) filter (where kind = 'blocked' and external_id like 'cal:%'), 0)::int as blocked
    from bookings where property_id = any(${ids}) and source = 'repull' and check_out >= current_date`;
  out.bookings = b.bookings; out.blockedNights = b.blocked;
  const [c] = await t<{ n: number }[]>`select count(*)::int as n from repull_blocks where property_id = any(${ids}) and night >= current_date`.catch(() => [{ n: 0 }]);
  out.closedNights = c.n;
  try {
    const i = await inboxDb(accountId);
    const [x] = await i<{ n: number; unread: number }[]>`select count(*)::int as n, count(*) filter (where last_incoming and (seen_at is null or seen_at < last_message_at) and not archived)::int as unread
      from inbox_threads where source = 'repull'`;
    const [y] = await i<{ synced_at: Date | null }[]>`select synced_at from inbox_sync where source = 'repull'`;
    out.conversations = x.n; out.unread = x.unread; out.inboxAt = y?.synced_at ?? null;
  } catch { /* inbox not set up yet */ }
  return out;
}
