import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { monthStart, setStatus } from "@/lib/bills";

export const dynamic = "force-dynamic";

/** Marks a bill paid, not paid or a problem for a month: { m: "2026-12", status, amount?, note?, paid_on? }. Admins only. */
export const PUT = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Bill not found.", 404);
  const b = await req.json().catch(() => ({}));
  if (typeof b.m !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(b.m)) bad("Which month?");
  await setStatus(me.account_id, id, monthStart(b.m), b, me.name);
  return json({ ok: true });
});
