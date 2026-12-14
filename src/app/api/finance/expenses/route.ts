import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { saveExpense } from "@/lib/finance";

export const dynamic = "force-dynamic";

/** Add an expense to a home: { homeId, category, note, amount, date, repeat: "once" | "monthly", ends? } */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  return json({ id: await saveExpense(me.account_id, null, await req.json().catch(() => ({}))) });
});
