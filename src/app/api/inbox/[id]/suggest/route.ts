import { localGuide } from "@/lib/local-guide";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { aiConfigured, draftReply } from "@/lib/ai";
import { inboxDb, requireInbox } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const SITE: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia", direct: "the host's own website" };

/** A suggested reply, in English, for the host to check and edit before sending. */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
  if (!aiConfigured()) bad("Suggested replies need TrustiHost AI, which isn't switched on.", 503);
  const t = await inboxDb(me.account_id);
  const [th] = await t<{ guest_name: string | null; channel: string | null; property_id: string | null; check_in: string | null; check_out: string | null; guests: number | null; reservation_status: string | null }[]>`
    select guest_name, channel, property_id, to_char(check_in, 'DD Mon YYYY') as check_in, to_char(check_out, 'DD Mon YYYY') as check_out, guests, reservation_status
    from inbox_threads where id = ${id}`;
  if (!th) bad("Conversation not found.", 404);
  const msgs = (await t<{ incoming: boolean; body: string; body_en: string | null }[]>`
    select incoming, body, body_en from inbox_messages where thread_id = ${id} and body <> '' order by sent_at desc limit 14`).reverse();
  if (!msgs.length) bad("There's nothing to reply to yet.", 400);
  const s = await db();
  const [p] = th.property_id ? await s<{ name: string; city: string }[]>`select name, city from properties where id = ${th.property_id}` : [];
  const text = await draftReply({
    guest: (th.guest_name || "Guest").split(/\s+/)[0],
    listing: p ? `${p.name}${p.city ? `, ${p.city}` : ""}` : "not known",
    stay: th.check_in && th.check_out ? `${th.check_in} to ${th.check_out}${th.guests ? `, ${th.guests} guests` : ""}` : "dates not known",
    site: SITE[th.channel ?? ""] ?? "a booking site",
    status: th.reservation_status ?? "unknown",
    nearby: th.property_id ? await localGuide(th.property_id).catch(() => null) : null,
    messages: msgs.map((m) => ({ from: m.incoming ? "guest" : "host", text: (m.body_en || m.body).slice(0, 1500) })),
  });
  if (!text) bad("Couldn't suggest a reply just now. Please try again.", 502);
  return json({ text });
});
