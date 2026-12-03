import { requireStaff } from "@/lib/auth";
import { handle, json, str } from "@/lib/http";
import { createInvoice, listInvoices, profileOf } from "@/lib/invoices";
import { hostLogins } from "@/lib/crew-hosts";

export const dynamic = "force-dynamic";

/** Cleaners: their invoices to every host. Hosts: the invoices their cleaners have sent them. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { cleaning: true });
  const invoices = await listInvoices(me);
  if (!me.cleaning_only) return json({ side: "host", invoices });
  const p = await profileOf(me);
  return json({ side: "cleaner", invoices, hosts: (await hostLogins(me)).map((h) => ({ as: h.as, host: h.host })), ready: !!p.payment.trim() || !!p.logo });
});

/** A cleaner starts a new invoice for one of their hosts (`as` is their login at that host). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  const b = await req.json().catch(() => ({}));
  const id = await createInvoice(me, str(b.as, 40, "Host"), b);
  return json({ id });
});
