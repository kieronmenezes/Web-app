import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { loadClean, requireCleaningPlan, snapshotTasks } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

/** The cleaner starts: the property's checklist is copied onto this clean and the clock starts. */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t, clean } = await loadClean(me, id);
  if (clean.status === "done" || clean.status === "cancelled") bad("This clean is already closed.", 409);
  await snapshotTasks(t, id, clean.property_id);
  await t`update cleans set status = 'in_progress', started_at = coalesce(started_at, now()), cleaner_id = coalesce(cleaner_id, ${me.id}) where id = ${id}`;
  return json({ ok: true });
});
