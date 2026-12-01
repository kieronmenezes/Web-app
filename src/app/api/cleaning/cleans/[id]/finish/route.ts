import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { finishProblems, loadClean, requireCleaningPlan } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

/** Finish the clean once every required task (including the before/after videos) and the inventory count are done. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t, clean } = await loadClean(me.account_id, id);
  if (clean.status !== "in_progress") bad("Start the clean first.", 409);
  const problems = await finishProblems(t, id, clean.property_id);
  if (problems.length) bad("Not quite finished: " + problems.join("; ") + ".", 409);
  const body = await req.json().catch(() => ({}));
  await t`update cleans set status = 'done', finished_at = now(), finish_note = ${str(body.note, 1000, "Note", false) || null} where id = ${id}`;
  const restock = await t`select name, count, par, unit from inventory_counts where clean_id = ${id} and count < par order by name`;
  return json({ ok: true, restock });
});
