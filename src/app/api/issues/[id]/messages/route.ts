import { after } from "next/server";
import { db } from "@/lib/db";
import { handle, json, bad, str } from "@/lib/http";
import { addMessage, guestIssue, guestToken, runAssistant } from "@/lib/issues";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Guest sends a chat message: to the assistant while troubleshooting, to the team after that. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const issue = await guestIssue(id, guestToken(req));
  const body = await req.json().catch(() => ({}));
  const text = str(body.text, 2000, "Message");
  if (issue.ai_pending) bad("The assistant is still replying. Wait a moment and send again.", 409);
  const s = await db();
  if (issue.status === "troubleshooting") await s`update issues set ai_pending = true where id = ${id}`;
  await addMessage(issue, "guest", text);
  if (issue.status === "troubleshooting") after(() => runAssistant(id));
  return json({ ok: true });
});
