import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { suggestOrder } from "@/lib/photo-agent";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Runs the Photo Agent: it looks at every photo and suggests the order, cover and captions. Nothing is sent to Airbnb. */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Listing not found.", 404);
  return json({ suggestion: await suggestOrder(me.account_id, id, me.name) });
});
