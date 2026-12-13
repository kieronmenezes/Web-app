import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { BankError, connectEndute, syncConnection } from "@/lib/banking";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Owner account only: links the banks in the owner's own Endute app, then reads their bill payments straight away. */
export const POST = handle(async () => {
  const me = await requireStaff(true);
  if (!me.is_owner) bad("Not found.", 404);
  try {
    const id = await connectEndute(me.account_id, me.name);
    const r = await syncConnection(me.account_id, id);
    return json({ id, ...r });
  } catch (e) { if (e instanceof BankError) bad(e.message, 502); throw e; }
});
