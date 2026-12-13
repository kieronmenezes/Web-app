import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { applyOrder } from "@/lib/photo-agent";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** { order: [photo ids], captions?: { [photoId]: caption } }: sends the order, cover and captions to Airbnb. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Listing not found.", 404);
  return json(await applyOrder(me.account_id, id, await req.json().catch(() => ({})), me.name));
});
