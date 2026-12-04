import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { setBookingMoney } from "@/lib/landlords";

export const dynamic = "force-dynamic";

/** The host sets what a stay paid (and the guest's name), for bookings whose calendar link doesn't include them. */
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const me = await requireStaff(true);
  await setBookingMoney(me.account_id, id, await req.json().catch(() => ({})));
  return json({ ok: true });
});
