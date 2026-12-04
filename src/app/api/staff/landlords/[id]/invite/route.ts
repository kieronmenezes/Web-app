import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { getLandlord, inviteLink, textInvite } from "@/lib/landlords";

export const dynamic = "force-dynamic";

/** Makes a new sign-up link for the landlord (cancelling any older one). With {text: true}, texts it to them too. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  await getLandlord(me.account_id, id);
  if (b.text === true) { await textInvite(me.account_id, id); return json({ texted: true }); }
  return json({ link: await inviteLink(me.account_id, id) });
});
