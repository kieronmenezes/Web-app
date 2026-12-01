import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { accountProperties, channelDb } from "@/lib/channels";

export const dynamic = "force-dynamic";

/** Remove a direct booking or block added in TrustiHost (platform bookings are changed on the platform). */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Booking not found.", 404);
  const props = await accountProperties(me.account_id);
  const t = await channelDb(me.account_id);
  const [b] = await t<{ id: string }[]>`delete from bookings where id = ${id} and source = 'manual' and property_id = any(${props.map((p) => p.id)}) returning id`;
  if (!b) bad("Only bookings and blocks added in TrustiHost can be removed here. Change platform bookings on the platform.", 404);
  return json({ ok: true });
});
