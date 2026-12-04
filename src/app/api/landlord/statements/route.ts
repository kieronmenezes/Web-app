import { handle, json } from "@/lib/http";
import { buildStatement, issuedStatements, requireLandlord, thisMonth } from "@/lib/landlords";

export const dynamic = "force-dynamic";

/** The landlord's monthly statements, plus this month so far. */
export const GET = handle(async () => {
  const l = await requireLandlord();
  const sent = await issuedStatements(l.id);
  const now = await buildStatement(l, thisMonth());
  return json({
    current: { month: now.month, gross: now.gross, fee: now.fee, net: now.net, stays: now.lines.length, currency: now.currency },
    statements: sent.map((x) => ({ month: x.month, gross: x.data.gross, fee: x.data.fee, net: x.data.net, stays: x.data.lines.length, currency: x.data.currency, sent_at: x.sent_at })),
  });
});
