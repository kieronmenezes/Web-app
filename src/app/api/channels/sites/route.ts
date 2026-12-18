import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { getAccount, originOf, paidForBookingSites } from "@/lib/billing";
import { connectSession, disconnectProvider, removeRepull, repullAvailable, repullConfigured, repullConnections, repullFromEnv, saveRepullKey, syncRepull } from "@/lib/repull";
import { db } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { accountProperties, channelDb } from "@/lib/channels";
import { inboxDb } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Booking-site connection status for Integrations: which sites are linked, when it last synced, what's come in.
 * `owner` (TrustiHost's own account only) adds the platform key settings; hosts never see the provider behind it.
 */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const a = await getAccount(me.account_id);
  // The Repull key: TrustiHost's own account holds the platform key; any host admin can also use their own Repull key.
  // Back-end settings (the Repull key) are for TrustiHost's own account only; hosts just see their booking sites.
  const owner = a?.is_owner ? { keySaved: !!decrypt(a?.repull_api_key_enc), fromEnv: repullFromEnv(a), platform: true } : null;
  // Hosts pay before connecting: every listing connected is billed to TrustiHost.
  const canConnect = paidForBookingSites(a) || !!decrypt(a?.repull_api_key_enc)?.trim();
  if (!repullConfigured(a)) return json({ configured: false, available: await repullAvailable(), owner, canConnect });
  let connections: Awaited<ReturnType<typeof repullConnections>> = [], problem: string | null = null;
  // The booking-site service can be slow: never let it hold the page up (phones give up on slow requests).
  const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), ms))]);
  const [conn, st] = await Promise.allSettled([within(repullConnections(me.account_id), 12_000), within(stats(me.account_id), 12_000)]);
  if (conn.status === "fulfilled") connections = conn.value;
  else problem = (conn.reason as Error)?.message === "slow" ? null : (conn.reason as Error)?.message ?? null;
  return json({
    configured: true, available: true, owner, canConnect, connections, problem: problem ?? a!.repull_error,
    syncedAt: a!.repull_synced_at, pushCalendar: a!.repull_push_calendar !== false, live: await live(a!), stats: st.status === "fulfilled" ? st.value : null,
  });
});

/** Open a booking site's sign-in, disconnect one, sync now, or save / remove a Repull API key (admins). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  switch (b.action) {
    case "save-key": await saveRepullKey(me.account_id, String(b.key ?? "").trim()); return json({ ok: true, sync: await syncRepull(me.account_id).catch((e) => ({ error: (e as Error).message })) });
    case "remove-key": await removeRepull(me.account_id); return json({ ok: true });
    case "connect": {
      const provider = typeof b.provider === "string" && /^[a-z0-9._-]{2,40}$/.test(b.provider) ? b.provider : bad("Choose a booking site.");
      // Signing in from "Import new listings" comes back to the listings picker; everything else to Integrations.
      const back = b.back === "listings" ? "/staff/integrations/listings?sites=back" : "/staff/integrations?sites=back";
      return json({ url: await connectSession(me.account_id, `${originOf(req)}${back}`, provider) });
    }
    case "disconnect": await disconnectProvider(me.account_id, String(b.provider ?? "")); return json({ ok: true });
    case "sync": return json(await syncRepull(me.account_id));
    case "push-calendar": {
      const on = b.on === true;
      const s = await db();
      await s`update accounts set repull_push_calendar = ${on} where id = ${me.account_id}`;
      return json({ ok: true, on });
    }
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

/** Instant updates: the host's own update link, or (hosts on TrustiHost's key) TrustiHost's main one. */
async function live(a: { repull_webhook_id: string | null; repull_workspace_id: string | null; repull_api_key_enc: string | null; is_owner: boolean }) {
  if (a.repull_webhook_id) return true;
  if (a.is_owner || a.repull_api_key_enc || !a.repull_workspace_id) return false;
  const s = await db();
  const [o] = await s<{ id: string }[]>`select id from accounts where is_owner and repull_webhook_id is not null limit 1`;
  return !!o;
}
