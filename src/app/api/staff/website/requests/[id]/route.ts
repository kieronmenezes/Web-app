import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { confirmRequest, requestById, sdb } from "@/lib/booking-site";
import { channelDb } from "@/lib/channels";

export const dynamic = "force-dynamic";

/** Accept or decline a booking request from the website, or cancel a website booking. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  const r = await requestById(me.account_id, id);
  if (!r) bad("That booking doesn't exist.", 404);
  const action = (await req.json().catch(() => ({}))).action;
  const s = await sdb();
  if (action === "accept") {
    if (r!.status !== "request" && r!.status !== "inquiry") bad("This request has already been answered.");
    await confirmRequest(me.account_id, r!);
  } else if (action === "decline") {
    if (r!.status !== "request" && r!.status !== "inquiry") bad("This request has already been answered.");
    await s`update site_requests set status = 'declined', decided_at = now() where id = ${r!.id}`;
  } else if (action === "cancel") {
    if (r!.status !== "confirmed") bad("Only confirmed bookings can be cancelled.");
    if (r!.booking_id) { const c = await channelDb(me.account_id); await c`delete from bookings where id = ${r!.booking_id}`; }
    await s`update site_requests set status = 'cancelled', decided_at = now() where id = ${r!.id}`;
  } else bad("Choose accept, decline or cancel.");
  return json({ ok: true });
});
