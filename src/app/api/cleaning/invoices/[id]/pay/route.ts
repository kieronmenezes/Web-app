import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { originOf } from "@/lib/billing";
import { payByCard } from "@/lib/invoice-card";

export const dynamic = "force-dynamic";

/** The host pays a cleaner's invoice by card: returns Stripe's payment page. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const me = await requireStaff(false, { cleaning: true });
  return json(await payByCard(me, id, originOf(req)));
});
