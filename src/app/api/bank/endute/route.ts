import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { BankError, connectEndute, syncConnection } from "@/lib/banking";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Owner account only: links the banks in the owner's own Endute app, one connection per bank, then reads their bill payments straight away. */
export const POST = handle(async () => {
  const me = await requireStaff(true);
  if (!me.is_owner) bad("Not found.", 404);
  try {
    const ids = await connectEndute(me.account_id, me.name);
    const banks: { id: string; added: number; matched: number; read: number; bills: number; error?: string }[] = [];
    for (const id of ids) {
      try { banks.push({ id, ...(await syncConnection(me.account_id, id)) }); }
      catch (e) { if (!(e instanceof BankError)) throw e; banks.push({ id, added: 0, matched: 0, read: 0, bills: 0, error: e.message }); }
    }
    return json({ banks });
  } catch (e) { if (e instanceof BankError) bad(e.message, 502); throw e; }
});
