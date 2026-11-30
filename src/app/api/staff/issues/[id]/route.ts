import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { staffIssue, staffView } from "@/lib/issues";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  const issue = await staffIssue(id, me);
  return json({ issue: await staffView(issue) });
});
