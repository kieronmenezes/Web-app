import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { addMessage, staffIssue, issueDb } from "@/lib/issues";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NOTE: Record<string, string> = {
  on_the_way: "The technician is on the way to the property.",
  escalated: "This job is back in the maintenance queue.",
};

/** Move a job to "on the way", or back to the queue. Fixing goes through /fix. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { maintenance: true });
  const { id } = await ctx.params;
  const issue = await staffIssue(id, me);
  const body = await req.json().catch(() => ({}));
  const status = String(body.status);
  if (!Object.hasOwn(NOTE, status)) bad("Unknown status."); // not `in`, which also accepts names like "constructor"
  if (status === "on_the_way" && !issue.assigned_tech_id) bad("Assign the job to someone first.", 409);
  const s = await issueDb(issue);
  if (status === "escalated")
    await s`update issues set status = 'escalated', assigned_tech_id = null, closed_at = null, escalated_at = coalesce(escalated_at, now()), updated_at = now() where id = ${id}`;
  else await s`update issues set status = ${status}, updated_at = now() where id = ${id}`;
  await addMessage(issue, "system", NOTE[status]);
  return json({ ok: true });
});
