import { db } from "@/lib/db";
import { handle, json, bad } from "@/lib/http";
import { addMessage, guestIssue, guestToken } from "@/lib/issues";

export const dynamic = "force-dynamic";

/** Guest says the assistant's steps fixed it. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const issue = await guestIssue(id, guestToken(req));
  if (issue.status !== "troubleshooting") bad("This report is already with the maintenance team.", 409);
  const s = await db();
  await s`update issues set status = 'resolved', closed_at = now(), updated_at = now() where id = ${id}`;
  await addMessage(issue, "system", "The guest fixed this with the assistant's help.");
  return json({ ok: true });
});
