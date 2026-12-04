import { requireStaff } from "@/lib/auth";
import { bad, handle, json } from "@/lib/http";
import { originOf } from "@/lib/billing";
import { cardStatus, startCardSetup } from "@/lib/invoice-card";

export const dynamic = "force-dynamic";

/** Whether this cleaner can take card payments for their invoices. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { cleaning: true });
  if (!me.cleaning_only) bad("Only cleaners set up card payments.", 403);
  return json(await cardStatus(me));
});

/** Starts (or continues) setting up card payments on Stripe's own pages. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  return json({ url: await startCardSetup(me, originOf(req)) });
});
