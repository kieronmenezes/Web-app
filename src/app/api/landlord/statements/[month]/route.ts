import { bad, handle, json } from "@/lib/http";
import { MONTH, buildStatement, issuedStatement, requireLandlord, thisMonth } from "@/lib/landlords";

export const dynamic = "force-dynamic";

/** One month's statement: the one that was sent, or this month so far. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ month: string }> }) => {
  const { month } = await params;
  const l = await requireLandlord();
  if (!MONTH.test(month)) bad("Statement not found.", 404);
  if (month === thisMonth()) return json({ statement: await buildStatement(l, month), draft: true });
  const st = await issuedStatement(l.id, month);
  if (!st) bad("This statement hasn't been sent yet.", 404);
  return json({ statement: st, draft: false });
});
