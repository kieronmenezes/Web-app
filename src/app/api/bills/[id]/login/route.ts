import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { loginOf } from "@/lib/bills";

export const dynamic = "force-dynamic";

/** The supplier's online login for this bill, decrypted only when an admin asks to see it. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Bill not found.", 404);
  const l = await loginOf(me.account_id, id);
  return new Response(JSON.stringify(l), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
});
