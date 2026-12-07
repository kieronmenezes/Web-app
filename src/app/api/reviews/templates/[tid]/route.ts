import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { requireInbox } from "@/lib/inbox";
import { deleteTemplate, saveTemplate } from "@/lib/reviews";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;

/** Change a review-reply template (admins). */
export const PUT = handle(async (req: Request, ctx: { params: Promise<{ tid: string }> }) => {
  const me = await requireStaff(true);
  await requireInbox(me.account_id);
  const { tid } = await ctx.params;
  if (!UUID.test(tid)) bad("Template not found.", 404);
  const b = await req.json().catch(() => ({}));
  return json({ ...(await saveTemplate(me.account_id, tid, { name: b.name, body: b.body, auto: b.auto !== false })), canEdit: true });
});

/** Delete a template (admins). */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ tid: string }> }) => {
  const me = await requireStaff(true);
  await requireInbox(me.account_id);
  const { tid } = await ctx.params;
  if (!UUID.test(tid)) bad("Template not found.", 404);
  return json({ ...(await deleteTemplate(me.account_id, tid)), canEdit: true });
});
