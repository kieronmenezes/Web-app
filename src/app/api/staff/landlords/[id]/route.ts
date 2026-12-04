import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { getLandlord, issuedStatements, listLandlords, removeLandlord, updateLandlord } from "@/lib/landlords";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const me = await requireStaff(true);
  const landlord = await getLandlord(me.account_id, id);
  const all = await listLandlords(me.account_id);
  const sent = await issuedStatements(id);
  return json({
    landlord: { ...landlord, properties: all.landlords.find((l) => l.id === id)?.properties ?? [] }, properties: all.properties,
    statements: sent.map((x) => ({ month: x.month, net: x.data.net, gross: x.data.gross, currency: x.data.currency, sent_at: x.sent_at })),
  });
});

export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const me = await requireStaff(true);
  await updateLandlord(me.account_id, id, await req.json().catch(() => ({})));
  return json({ ok: true });
});

export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const me = await requireStaff(true);
  await removeLandlord(me.account_id, id);
  return json({ ok: true });
});
