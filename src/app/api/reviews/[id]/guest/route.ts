import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { reviewGuest } from "@/lib/reviews";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Submit your review of a guest (Airbnb: published and final; Vrbo / Expedia: stars only). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Review not found.", 404);
  const b = await req.json().catch(() => ({}));
  return json(await reviewGuest(me.account_id, id, {
    publicReview: typeof b.publicReview === "string" ? b.publicReview : undefined,
    privateFeedback: typeof b.privateFeedback === "string" ? b.privateFeedback : undefined,
    ratings: typeof b.ratings === "object" && b.ratings ? b.ratings : {},
    overall: b.overall, recommended: typeof b.recommended === "boolean" ? b.recommended : null,
  }, me.name));
});
