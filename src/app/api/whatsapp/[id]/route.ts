import { requireStaff } from "@/lib/auth";
import { markRead } from "@/lib/notifications";
import { handle, json, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { bookingFaces, requireWhatsApp, waDb, windowOpen, WINDOW_MS } from "@/lib/whatsapp";
import { videoSetup } from "@/lib/videos";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;

/** One conversation and its messages. Opening it marks it read. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireWhatsApp(me.account_id);
  const { id } = await ctx.params;
  if (!UUID.test(id)) bad("Conversation not found.", 404);
  const t = await waDb(me.account_id);
  const [thread] = await t<{ id: string; phone: string; name: string; property_id: string | null; last_inbound_at: Date | null; archived: boolean; photo_at: Date | null }[]>`
    select id, phone, name, property_id::text, last_inbound_at, archived, photo_at from wa_threads where id = ${id}`;
  if (!thread) bad("Conversation not found.", 404);
  await t`update wa_threads set seen_at = now() where id = ${id}`;
  // Opening the conversation clears its notifications.
  await markRead(me.links?.length ? me.links : [me.id], { urlPrefix: `/whatsapp?c=${id}` }).catch(() => {});
  const rows = await t<{ id: string; incoming: boolean; body: string; media: { type: string }[]; status: string | null; error: string | null; sender: string | null; template: string | null; sent_at: Date }[]>`
    select id, incoming, body, media, status, error, sender, template, sent_at from wa_messages where thread_id = ${id} order by sent_at, id`;
  const messages = rows.map((m) => ({ ...m, media: (m.media ?? []).map((x, i) => ({ type: x.type, url: `/api/whatsapp/media/${m.id}/${i}` })) }));
  const s = await db();
  const [prop] = thread.property_id ? await s<{ id: string; name: string; city: string }[]>`select id, name, city from properties where id = ${thread.property_id} and account_id = ${me.account_id}` : [];
  const issues = thread.property_id ? await t<{ id: string; ref: number; title: string }[]>`
    select id, ref, title from issues where property_id = ${thread.property_id} and status not in ('fixed', 'resolved') order by created_at desc limit 5`.catch(() => []) : [];
  const { last_inbound_at, photo_at, ...rest } = thread;
  const face = (await bookingFaces(t, [thread.phone])).get(thread.phone);
  return json({
    thread: {
      ...rest, open: windowOpen(last_inbound_at), closesAt: last_inbound_at ? new Date(new Date(last_inbound_at).getTime() + WINDOW_MS).toISOString() : null,
      // WhatsApp profile name; else the name on their booking. bookingName lets the team see where it came from.
      name: thread.name || face?.name || "", bookingName: face?.name ?? null,
      picture: photo_at ? `/api/whatsapp/${id}/photo?v=${new Date(photo_at).getTime()}` : face?.picture ?? null,
      ownPhoto: !!photo_at,
    },
    messages, property: prop ?? null, issues, videos: videoSetup(),
  });
});

/** Archive, mark unread, or set which home the guest is at. Only changes TrustiHost, never WhatsApp. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireWhatsApp(me.account_id);
  const { id } = await ctx.params;
  if (!UUID.test(id)) bad("Conversation not found.", 404);
  const b = await req.json().catch(() => ({}));
  const t = await waDb(me.account_id);
  if (typeof b.archived === "boolean") await t`update wa_threads set archived = ${b.archived} where id = ${id}`;
  if (b.unread === true) await t`update wa_threads set seen_at = null where id = ${id}`;
  if (typeof b.name === "string") await t`update wa_threads set name = ${b.name.trim().slice(0, 120)} where id = ${id}`;
  if (b.propertyId === null || (typeof b.propertyId === "string" && UUID.test(b.propertyId))) {
    if (b.propertyId) {
      const s = await db();
      const [p] = await s`select 1 from properties where id = ${b.propertyId} and account_id = ${me.account_id}`;
      if (!p) bad("That home isn't on your account.", 404);
    }
    await t`update wa_threads set property_id = ${b.propertyId} where id = ${id}`;
  }
  return json({ ok: true });
});
