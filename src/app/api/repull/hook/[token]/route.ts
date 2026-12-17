import { after } from "next/server";
import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { syncRepull } from "@/lib/repull";
import { syncInbox } from "@/lib/inbox";
import { syncReviews } from "@/lib/reviews";
import { generateCleans, requireCleaningPlan } from "@/lib/cleaning";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Repull calls this private link when a booking, message or listing changes. Events from a host's own
 * sub-workspace arrive on TrustiHost's main link, tagged with `workspaceId`: that picks which host to update.
 * We don't act on anything else the call says: its event type only decides what to re-read from Repull.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{30,64}$/.test(token)) return json({ ok: false }, 404);
  const s = await db();
  const [via] = await s<{ id: string; is_owner: boolean }[]>`select id, is_owner from accounts where repull_hook_token = ${token}
    and (repull_api_key_enc is not null or is_owner or repull_workspace_id is not null)`;
  if (!via) return json({ ok: false }, 404);
  const b = (await req.json().catch(() => ({}))) as { type?: unknown; event?: unknown; workspaceId?: unknown };
  const event = String(b.type ?? b.event ?? "");
  const ws = typeof b.workspaceId === "number" || typeof b.workspaceId === "string" ? String(b.workspaceId) : "";
  let id = via.id;
  if (ws) {
    // Only the main link (TrustiHost's own account) can speak for other hosts' workspaces.
    const [host] = via.is_owner ? await s<{ id: string }[]>`select id from accounts where repull_workspace_id = ${ws}` : [];
    // No other host has this workspace: it's the link owner's own workspace (its events are tagged too), so update them.
    if (host) id = host.id;
  }
  await s`update accounts set repull_hook_at = now(), repull_hook_event = ${event.slice(0, 60) || null} where id = ${id}`.catch(() => {});
  const messages = /message|inquiry|conversation/.test(event);
  const reviews = /review/.test(event);
  const bookings = (!messages && !reviews) || /inquiry/.test(event) || !event;
  // A booking request answered or expired changes the label on its conversation too.
  const inbox = messages || /reservation/.test(event);
  after(async () => {
    // Bookings first, so the inbox sees an accepted request as a booking.
    if (bookings) {
      try { await syncRepull(id, true); } catch (e) { console.error("repull update failed", id, e); }
      try { await requireCleaningPlan(id); await generateCleans(id); } catch { /* no cleaning plan */ }
    }
    if (inbox) { try { await syncInbox(id, 1); } catch (e) { console.error("repull inbox update failed", id, e); } }
    if (reviews) { try { await syncReviews(id, 1); } catch (e) { console.error("repull reviews update failed", id, e); } }
  });
  return json({ ok: true });
});
