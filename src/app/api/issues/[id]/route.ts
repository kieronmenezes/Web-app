import { handle, json } from "@/lib/http";
import { guestIssue, guestToken, guestView } from "@/lib/issues";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const issue = await guestIssue(id, guestToken(req));
  return json({ issue: await guestView(issue) });
});
