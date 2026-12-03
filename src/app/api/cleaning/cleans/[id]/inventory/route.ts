import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { loadClean, requireCleaningPlan } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

/** Save the cleaner's supply counts. Anything under its target level goes on the restock list. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t, clean } = await loadClean(me, id);
  if (clean.status !== "in_progress") bad("Start the clean first.", 409);
  const body = await req.json().catch(() => ({}));
  const counts = Array.isArray(body.counts) ? body.counts : bad("Send the counts.");
  const items = await t<{ id: string; name: string; par: number; unit: string }[]>`select id, name, par, unit from inventory_items where property_id = ${clean.property_id}`;
  for (const c of counts) {
    const item = items.find((i) => i.id === c?.itemId);
    const n = Number(c?.count);
    if (!item || !Number.isInteger(n) || n < 0 || n > 100000) continue;
    await t`insert into inventory_counts (clean_id, item_id, name, par, unit, count) values (${id}, ${item.id}, ${item.name}, ${item.par}, ${item.unit}, ${n})
      on conflict (clean_id, item_id) do update set count = excluded.count, name = excluded.name, par = excluded.par, counted_at = now()`;
  }
  const low = await t`select name, count, par, unit from inventory_counts where clean_id = ${id} and count < par order by name`;
  return json({ ok: true, restock: low });
});
