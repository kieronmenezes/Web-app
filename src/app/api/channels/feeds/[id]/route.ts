import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { accountProperties, channelDb } from "@/lib/channels";

export const dynamic = "force-dynamic";

/** Disconnect a calendar link (its imported bookings go with it). */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Connection not found.", 404);
  const props = await accountProperties(me.account_id);
  const t = await channelDb(me.account_id);
  const [f] = await t<{ id: string }[]>`delete from calendar_feeds where id = ${id} and property_id = any(${props.map((p) => p.id)}) returning id`;
  if (!f) bad("Connection not found.", 404);
  return json({ ok: true });
});
