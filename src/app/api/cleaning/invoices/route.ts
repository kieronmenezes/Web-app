import { requireStaff } from "@/lib/auth";
import { handle, json, str } from "@/lib/http";
import { createInvoice, listInvoices, profileOf } from "@/lib/invoices";
import { hostLogins } from "@/lib/crew-hosts";
import { billingConfigured } from "@/lib/billing";
import { idb } from "@/lib/invoices";

export const dynamic = "force-dynamic";

/** Cleaners: their invoices to every host. Hosts: the invoices their cleaners have sent them. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { cleaning: true });
  const invoices = await listInvoices(me);
  if (!me.cleaning_only) return json({ side: "host", invoices });
  const p = await profileOf(me);
  // Has this cleaner set up card payments? (Only worth asking if TrustiHost has Stripe.)
  const s = await idb();
  const ids = me.links?.length ? me.links : [me.id];
  const card = !billingConfigured() || !!(await s`select 1 from invoice_profiles where staff_id = any(${ids}) and card_ready limit 1`).length;
  return json({ side: "cleaner", invoices, hosts: (await hostLogins(me)).map((h) => ({ as: h.as, host: h.host })), ready: !!p.payment.trim() || !!p.logo, card });
});

/** A cleaner starts a new invoice for one of their hosts (`as` is their login at that host). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  const b = await req.json().catch(() => ({}));
  const id = await createInvoice(me, str(b.as, 40, "Host"), b);
  return json({ id });
});
