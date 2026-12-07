import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { guestList, saveGuest, syncGuests, TAGS } from "@/lib/crm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every guest, brought up to date with new bookings and website inquiries first. */
export const GET = handle(async () => {
  const me = await requireStaff();
  await syncGuests(me.account_id).catch((e) => console.error("guest sync failed", e));
  return json({ guests: await guestList(me.account_id), tags: TAGS });
});

/** Add a guest by hand (someone who booked by phone, for example). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const id = await saveGuest(me.account_id, null, await req.json().catch(() => ({})));
  return json({ id }, 201);
});
