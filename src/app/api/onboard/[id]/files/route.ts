import { handle, json, bad } from "@/lib/http";
import { landlordAccess, addFiles, logEvent } from "@/lib/onboarding";
import { ITEM } from "@/lib/onboarding-items";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { t, o } = await landlordAccess(id, req.headers.get("x-guest-token"));
  const item = new URL(req.url).searchParams.get("item") ?? "";
  if (!o.items.includes(item)) bad("That item isn't on this checklist.", 404);
  const [a] = await t<{ status: string }[]>`select status from onboarding_answers where onboarding_id = ${id} and item_key = ${item}`;
  if (a?.status === "approved") bad("The host has already approved this. Ask them if something needs changing.", 409);
  const ids = await addFiles(t, o, item, await req.formData(), `landlord:${o.contact_name || "Landlord"}`);
  return json({ ids }, 201);
});

/** The landlord can remove files they uploaded, until the host approves the item. */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { t, o } = await landlordAccess(id, req.headers.get("x-guest-token"));
  const fid = new URL(req.url).searchParams.get("file") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(fid)) bad("File not found.", 404);
  const [f] = await t<{ item_key: string; name: string }[]>`delete from onboarding_files f where f.id = ${fid} and f.onboarding_id = ${id} and f.uploaded_by like 'landlord:%'
    and not exists (select 1 from onboarding_answers a where a.onboarding_id = f.onboarding_id and a.item_key = f.item_key and a.status = 'approved')
    returning item_key, name`;
  if (!f) bad("That file can't be removed.", 404);
  await t`update onboarding_answers a set status = 'todo' where onboarding_id = ${id} and item_key = ${f.item_key} and status = 'submitted'
    and ${ITEM[f.item_key]?.files === "required" || ITEM[f.item_key]?.kind === "files"} and not exists (select 1 from onboarding_files x where x.onboarding_id = ${id} and x.item_key = ${f.item_key})`;
  await logEvent(t, id, o.contact_name || "Landlord", `Removed ${f.name} from ${ITEM[f.item_key]?.title ?? f.item_key}`);
  return json({ ok: true });
});
