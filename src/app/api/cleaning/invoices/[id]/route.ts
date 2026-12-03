import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { cleanerAction, deleteDraft, getInvoice, hostAction, shareKey } from "@/lib/invoices";
import { markRead } from "@/lib/notifications";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const me = await requireStaff(false, { cleaning: true });
  const { invoice } = await getInvoice(me, id);
  await markRead(me.links?.length ? me.links : [me.id], { urlPrefix: `/cleaning/invoices/${id}` }).catch(() => {});
  const share = invoice.status === "sent" || invoice.status === "paid" ? `/invoice/${id}?k=${shareKey(id)}` : null;
  return json({ invoice, side: me.cleaning_only ? "cleaner" : "host", share });
});

/** Cleaner: save / send / unsend / cancel. Host: paid / unpaid. */
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const me = await requireStaff(false, { cleaning: true });
  const b = await req.json().catch(() => ({}));
  if (me.cleaning_only) await cleanerAction(me, id, b);
  else await hostAction(me, id, b);
  return json({ ok: true });
});

export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const me = await requireStaff(false, { cleaning: true });
  await deleteDraft(me, id);
  return json({ ok: true });
});
