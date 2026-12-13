import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { lastSuggestion, readPhotos } from "@/lib/photo-agent";

export const dynamic = "force-dynamic";

/** The listing's photos as they are on Airbnb, its rooms, and the agent's last suggestion. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Listing not found.", 404);
  const { photos, rooms } = await readPhotos(me.account_id, id);
  return json({ photos, rooms, suggestion: await lastSuggestion(me.account_id, id) });
});
