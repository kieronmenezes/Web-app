import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { homeBills, moveToBills } from "@/lib/finance";
import { SERVICES } from "@/lib/bills";

export const dynamic = "force-dynamic";

/** This home's rent and regular bills from the Bills portal, and monthly Finance costs that could move there. Admins only. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  return json({ ...(await homeBills(me.account_id, (await ctx.params).id)), services: SERVICES });
});

/** { move: expenseId } - moves a monthly Finance cost into Bills. Admins only. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  if (typeof b.move !== "string" || !/^[0-9a-f-]{36}$/i.test(b.move)) bad("Expense not found.", 404);
  return json({ id: await moveToBills(me.account_id, (await ctx.params).id, b.move) });
});
