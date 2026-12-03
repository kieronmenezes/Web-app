import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { loadClean, requireCleaningPlan } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

/** Tick (or untick) a checklist task, optionally with a note. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string; taskId: string }> }) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  const { id, taskId } = await ctx.params;
  const { t, clean } = await loadClean(me, id);
  if (clean.status !== "in_progress") bad("Start the clean first.", 409);
  const body = await req.json().catch(() => ({}));
  const done = body.done === true;
  const [task] = await t<{ kind: string }[]>`select kind from clean_tasks where id = ${taskId} and clean_id = ${id}`;
  if (!task) bad("Task not found.", 404);
  if (done && task.kind !== "check") {
    const [m] = await t`select 1 from clean_media where task_id = ${taskId}`;
    if (!m) bad(task.kind === "video" ? "Add the video first." : "Add the photo first.", 409);
  }
  await t`update clean_tasks set done = ${done}, done_at = ${done ? new Date() : null}, done_by = ${done ? me.id : null},
    note = ${body.note !== undefined ? str(body.note, 500, "Note", false) || null : null} where id = ${taskId}`;
  return json({ ok: true });
});
