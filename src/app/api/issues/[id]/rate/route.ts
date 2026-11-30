import { db } from "@/lib/db";
import { handle, json, bad, str } from "@/lib/http";
import { guestIssue, guestToken } from "@/lib/issues";

export const dynamic = "force-dynamic";

/** Guest rates a finished job from 1 to 5. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const issue = await guestIssue(id, guestToken(req));
  if (issue.status !== "fixed" && issue.status !== "resolved") bad("You can rate the fix once it's marked as fixed.", 409);
  const body = await req.json().catch(() => ({}));
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) bad("Choose a rating from 1 to 5 stars.");
  const comment = str(body.comment, 1000, "Comment", false);
  const s = await db();
  await s`update issues set rating = ${rating}, rating_comment = ${comment || null}, updated_at = now() where id = ${id}`;
  return json({ ok: true });
});
