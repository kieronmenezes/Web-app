import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { answerRequest } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Accept or decline the booking request on this conversation, or pre-approve its enquiry, on Airbnb / Vrbo. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
  const body = await req.json().catch(() => ({}));
  const action = body.action;
  if (action === "accept" || action === "preapprove") return json(await answerRequest(me.account_id, id, { action }));
  if (action === "decline") return json(await answerRequest(me.account_id, id, { action, reason: String(body.reason ?? ""), message: String(body.message ?? "") }));
  bad("Unknown action.");
});
