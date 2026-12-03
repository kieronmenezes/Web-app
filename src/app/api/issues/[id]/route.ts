import { handle, json } from "@/lib/http";
import { guestIssue, guestToken, guestView, issueDb } from "@/lib/issues";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const issue = await guestIssue(id, guestToken(req));
  const t = await issueDb(issue);
  await t`update issues set guest_seen_at = now() where id = ${id}`; // they're looking, so no need to text them
  return json({ issue: await guestView(issue) });
});
