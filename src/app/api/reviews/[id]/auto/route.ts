import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { requireInbox } from "@/lib/inbox";
import { cancelAutoReply } from "@/lib/reviews";

export const dynamic = "force-dynamic";

/** Stop the automatic reply waiting for this review, to write your own. */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Review not found.", 404);
  return json(await cancelAutoReply(me.account_id, id));
});
