import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { requireInbox } from "@/lib/inbox";
import { saveTemplate } from "@/lib/reviews";

export const dynamic = "force-dynamic";

/** Add a review-reply template (admins). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireInbox(me.account_id);
  const b = await req.json().catch(() => ({}));
  return json({ ...(await saveTemplate(me.account_id, null, { name: b.name, body: b.body, auto: b.auto !== false })), canEdit: true }, 201);
});
