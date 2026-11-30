import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str, readPhotos } from "@/lib/http";
import { addMessage, loadIssue } from "@/lib/issues";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Close a job with proof: what was done, parts, cost and "after" photos. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  const issue = await loadIssue(id);
  if (!issue) bad("That job doesn't exist.", 404);
  if (issue.status === "fixed" || issue.status === "resolved") bad("This job is already closed.", 409);
  const form = await req.formData().catch(() => bad("Send the fix details as a form."));
  const note = str(form.get("note"), 2000, "What you did");
  const parts = str(form.get("parts"), 500, "Parts used", false);
  const costRaw = str(form.get("cost"), 12, "Cost", false).replace(/[£$€,\s]/g, "");
  const cost = costRaw ? Number(costRaw) : null;
  if (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > 1e7)) bad("Enter the cost as a number, like 45.50.");
  const photos = await readPhotos(form, "photos", 4);
  const s = await db();
  for (const p of photos) await s`insert into photos (issue_id, kind, mime, data) values (${id}, 'fix', ${p.mime}, ${p.data})`;
  await s`update issues set status = 'fixed', closed_at = now(), fix_note = ${note}, fix_parts = ${parts || null}, fix_cost = ${cost},
    assigned_tech_id = coalesce(assigned_tech_id, ${me.id}), updated_at = now() where id = ${id}`;
  await addMessage(issue, "system", "Marked as fixed by the maintenance team. Please rate the fix below.");
  return json({ ok: true });
});
