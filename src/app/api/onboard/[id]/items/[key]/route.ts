import { handle, json, bad } from "@/lib/http";
import { landlordAccess, saveAnswer } from "@/lib/onboarding";

export const dynamic = "force-dynamic";

export const PUT = handle(async (req: Request, ctx: { params: Promise<{ id: string; key: string }> }) => {
  const { id, key } = await ctx.params;
  const { t, o } = await landlordAccess(id, req.headers.get("x-guest-token"));
  const [a] = await t<{ status: string }[]>`select status from onboarding_answers where onboarding_id = ${id} and item_key = ${key}`;
  if (a?.status === "approved") bad("The host has already approved this. Ask them if something needs changing.", 409);
  const status = await saveAnswer(t, o, key, await req.json().catch(() => ({})), { who: o.contact_name || "Landlord", host: false });
  return json({ status });
});
