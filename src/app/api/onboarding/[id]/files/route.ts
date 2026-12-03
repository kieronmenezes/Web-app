import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { obDb, getOnboarding, addFiles } from "@/lib/onboarding";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  const t = await obDb(me.account_id);
  const o = await getOnboarding(t, id);
  const item = new URL(req.url).searchParams.get("item") ?? "";
  if (!o.items.includes(item)) return json({ error: "That item isn't on this checklist." }, 404);
  const ids = await addFiles(t, o, item, await req.formData(), me.name);
  return json({ ids }, 201);
});
