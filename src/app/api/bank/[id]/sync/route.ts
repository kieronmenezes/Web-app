import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { BankError, syncConnection } from "@/lib/banking";
import { psuOf } from "../../psu";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Check now": reads new payments and marks matching bills paid. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Bank connection not found.", 404);
  try { return json(await syncConnection(me.account_id, id, psuOf(req))); }
  catch (e) { if (e instanceof BankError) bad(e.message, e.expired ? 409 : 502); throw e; }
});
