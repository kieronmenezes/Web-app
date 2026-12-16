import { requireStaff } from "@/lib/auth";
import { bad, handle, json } from "@/lib/http";
import { deleteExpense, expenseById, saveExpense, setExpenseMonth } from "@/lib/finance";

export const dynamic = "force-dynamic";
const idOf = async (ctx: { params: Promise<{ id: string }> }) => {
  const id = (await ctx.params).id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Expense not found.", 404);
  return id;
};

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const e = await expenseById(me.account_id, await idOf(ctx));
  if (!e) bad("Expense not found.", 404);
  return json(e);
});
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  // { month, amount | skip | reset }: one rent month of a monthly cost.
  if (typeof b.month === "string") await setExpenseMonth(me.account_id, await idOf(ctx), b);
  else await saveExpense(me.account_id, await idOf(ctx), b);
  return json({ ok: true });
});
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  await deleteExpense(me.account_id, await idOf(ctx));
  return json({ ok: true });
});
