import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { getAccount, originOf } from "@/lib/billing";
import { connectSession, disconnectProvider, removeRepull, repullConfigured, repullConnections, repullFromEnv, saveRepullKey, syncRepull } from "@/lib/repull";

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
    syncedAt: a!.repull_synced_at, live: !!a!.repull_webhook_id,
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
      return json({ url: await connectSession(me.account_id, `${originOf(req)}/channels?view=connections&repull=back`, provider) });
    }
    case "disconnect": await disconnectProvider(me.account_id, String(b.provider ?? "")); return json({ ok: true });
    case "sync": return json(await syncRepull(me.account_id));
    default: bad("Unknown action.");
  }
});
