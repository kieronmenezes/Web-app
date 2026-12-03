import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { after } from "next/server";
import { db } from "@/lib/db";
import { finishProblems, loadClean, requireCleaningPlan } from "@/lib/cleaning";
import { guestReady } from "@/lib/clean-alerts";

export const dynamic = "force-dynamic";

/** Finish the clean once every required task (including the before/after videos) and the inventory count are done. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t, clean } = await loadClean(me, id);
  if (clean.status !== "in_progress") bad("Start the clean first.", 409);
  const problems = await finishProblems(t, id, clean.property_id);
  if (problems.length) bad("Not quite finished: " + problems.join("; ") + ".", 409);
  const body = await req.json().catch(() => ({}));
  await t`update cleans set status = 'done', finished_at = now(), finish_note = ${str(body.note, 1000, "Note", false) || null} where id = ${id}`;
  const restock = await t`select name, count, par, unit from inventory_counts where clean_id = ${id} and count < par order by name`;
  const [r] = await t<{ minutes: number | null; score: number | null; damage: number; alerted: boolean }[]>`
    select round(extract(epoch from (finished_at - started_at)) / 60)::int as minutes, ready_alerted as alerted,
      (select round(avg((m.ai->>'score')::int))::int from clean_media m where m.clean_id = c.id and m.stage = 'ghost' and m.ai ? 'score') as score,
      (select count(*)::int from clean_media m where m.clean_id = c.id and m.stage = 'damage') as damage
    from cleans c where id = ${id}`;
  if (!r.alerted) {
    await t`update cleans set ready_alerted = true where id = ${id}`;
    const s = await db();
    const [prop] = await s<{ name: string }[]>`select name from properties where id = ${clean.property_id}`;
    after(() => guestReady(me.account_id, { id, property: prop?.name ?? "Your property", cleaner: me.name, minutes: r.minutes, score: r.score, restock: restock.length, damage: r.damage }));
  }
  return json({ ok: true, restock });
});
