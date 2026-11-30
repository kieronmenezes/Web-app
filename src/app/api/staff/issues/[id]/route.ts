import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { loadIssue, staffView } from "@/lib/issues";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireStaff();
  const { id } = await ctx.params;
  const issue = await loadIssue(id);
  if (!issue) bad("That job doesn't exist.", 404);
  return json({ issue: await staffView(issue) });
});
