import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { sendMessage } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Reply to the guest. Sent through Repull on the conversation's own channel, so it arrives on Airbnb, Booking.com etc. like any host message. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
  const body = await req.json().catch(() => ({}));
  const text = str(body.text, 5000, "Message");
  const to = typeof body.translateTo === "string" ? body.translateTo : null;
  return json({ ok: true, ...(await sendMessage(me.account_id, id, text, me.name, to)) }, 201);
});
