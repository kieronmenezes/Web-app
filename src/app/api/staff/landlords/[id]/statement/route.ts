import { requireStaff } from "@/lib/auth";
import { bad, handle, json } from "@/lib/http";
import { MONTH, buildStatement, getLandlord, issueStatement, issuedStatement, prevMonth, thisMonth } from "@/lib/landlords";
import { markRead } from "@/lib/notifications";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** A month's statement as it stands now (the stays and amounts), and the one sent to the landlord, if any. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const me = await requireStaff(true);
  const l = await getLandlord(me.account_id, id);
  const month = new URL(req.url).searchParams.get("month") || prevMonth(thisMonth());
  if (!MONTH.test(month)) bad("Choose a month.");
  await markRead([me.id], { urlPrefix: `/staff/landlords/${id}` }).catch(() => {});
  return json({ statement: await buildStatement(l, month), sent: await issuedStatement(id, month), canSend: month < thisMonth() });
});

/** Sends (or re-sends, after changes) a month's statement to the landlord. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const me = await requireStaff(true);
  const l = await getLandlord(me.account_id, id);
  const b = await req.json().catch(() => ({}));
  const st = await issueStatement(l, String(b.month ?? ""), { allowMissing: b.allowMissing === true });
  return json({ ok: true, net: st.net });
});
