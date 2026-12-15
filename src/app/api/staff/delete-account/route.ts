import { requireStaff, endSession } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { deleteMyAccount, deletionScope } from "@/lib/account-delete";

export const dynamic = "force-dynamic";

/** What "Delete my account" will remove for the signed-in person. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { allowInactive: true, cleaning: true, maintenance: true });
  return json({ scope: await deletionScope(me) });
});

/** Deletes the signed-in person's login, or (for the last admin) closes the whole account. Needs { confirm: "DELETE" }. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { allowInactive: true, cleaning: true, maintenance: true });
  const body = await req.json().catch(() => ({}));
  if (String(body.confirm ?? "").trim().toUpperCase() !== "DELETE") bad("Type DELETE to confirm.");
  const r = await deleteMyAccount(me);
  await endSession(req);
  return json(r);
});
