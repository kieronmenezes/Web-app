import { requireOwner } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { setHostCharging } from "@/lib/billing";
import { ownerResetLink } from "@/lib/password-reset";

export const dynamic = "force-dynamic";

/** For TrustiHost only: start charging a free host, or let a host use TrustiHost free. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireOwner();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  if (body.action === "reset") return json(await ownerResetLink(id, new URL(req.url).origin));
  if (body.action !== "charge" && body.action !== "free") bad("Unknown action.");
  await setHostCharging(id, body.action === "charge");
  return json({ ok: true });
});
