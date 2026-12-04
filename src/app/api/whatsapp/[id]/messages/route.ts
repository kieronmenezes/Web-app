import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { sendTemplate, sendText } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Reply on WhatsApp: a message ({ text }) within 24 hours of the guest's last message, otherwise an approved template ({ template, vars }). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
  const b = await req.json().catch(() => ({}));
  if (typeof b.template === "string" && b.template) await sendTemplate(me.account_id, { threadId: id }, str(b.template, 64, "Template"), b.vars && typeof b.vars === "object" ? b.vars : {}, me.name);
  else await sendText(me.account_id, id, str(b.text, 4000, "Message"), me.name);
  return json({ ok: true }, 201);
});
