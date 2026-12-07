import { after } from "next/server";
import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { syncRepull } from "@/lib/repull";
import { generateCleans, requireCleaningPlan } from "@/lib/cleaning";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Repull calls this private link (one per host) when a reservation or listing changes.
 * We don't act on what the call says: it only tells us to re-read the host's data from Repull with their key.
 */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{30,64}$/.test(token)) return json({ ok: false }, 404);
  const s = await db();
  const [a] = await s<{ id: string }[]>`select id from accounts where repull_hook_token = ${token} and (repull_api_key_enc is not null or is_owner)`;
  if (!a) return json({ ok: false }, 404);
  after(async () => {
    try { await syncRepull(a.id); } catch (e) { console.error("repull update failed", a.id, e); return; }
    try { await requireCleaningPlan(a.id); await generateCleans(a.id); } catch { /* no cleaning plan */ }
  });
  return json({ ok: true });
});
