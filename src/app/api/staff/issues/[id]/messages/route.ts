import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { addMessage, loadIssue } from "@/lib/issues";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** A team member messages the guest (translated into the guest's language). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  const issue = await loadIssue(id);
  if (!issue) bad("That job doesn't exist.", 404);
  const body = await req.json().catch(() => ({}));
  await addMessage(issue, "staff", str(body.text, 2000, "Message"), me.id);
  return json({ ok: true });
});
