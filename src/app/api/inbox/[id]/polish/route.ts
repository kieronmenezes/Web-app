import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { aiConfigured, polishReply } from "@/lib/ai";
import { inboxDb, requireInbox } from "@/lib/inbox";
import { accountProperties } from "@/lib/channels";
import { localGuide } from "@/lib/local-guide";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const SITE: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia", direct: "the host's own website" };

/** Makes the host's typed reply sound better, keeping what they said. Returns the new wording for them to check. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
  if (!aiConfigured()) bad("This needs TrustiHost AI, which isn't switched on.", 503);
  const b = await req.json().catch(() => ({}));
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 4000) : "";
  if (!text) bad("Type your reply first.");
  const t = await inboxDb(me.account_id);
  const [th] = await t<{ guest_name: string | null; channel: string | null; reservation_status: string | null; property_id: string | null }[]>`select guest_name, channel, reservation_status, property_id::text from inbox_threads where id = ${id}`;
  if (!th) bad("Conversation not found.", 404);
  const msgs = (await t<{ incoming: boolean; body: string; body_en: string | null }[]>`
    select incoming, body, body_en from inbox_messages where thread_id = ${id} and body <> '' order by sent_at desc limit 12`).reverse();
  const p = (await accountProperties(me.account_id)).find((x) => x.id === th.property_id);
  const out = await polishReply({
    listing: p ? `${p.name}${p.city ? `, ${p.city}` : ""}` : undefined,
    nearby: p ? await localGuide(p.id).catch(() => null) : null,
    text, guest: (th.guest_name || "there").split(/\s+/)[0], site: SITE[th.channel ?? ""] ?? "a booking site", booked: th.reservation_status === "confirmed",
    messages: msgs.map((m) => ({ from: m.incoming ? "guest" : "host", text: (m.body_en || m.body).slice(0, 1500) })),
  });
  if (!out) bad("Couldn't improve it just now. Please try again.", 502);
  return json({ text: out });
});
