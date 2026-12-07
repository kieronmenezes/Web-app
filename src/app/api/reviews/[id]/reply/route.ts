import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { replyToReview } from "@/lib/reviews";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Post a public reply to a guest's review, on the site it was written on. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Review not found.", 404);
  const b = await req.json().catch(() => ({}));
  const text = str(b.message, 5000, "Reply");
  return json(await replyToReview(me.account_id, id, text, me.name, typeof b.name === "string" ? b.name : undefined), 201);
});
