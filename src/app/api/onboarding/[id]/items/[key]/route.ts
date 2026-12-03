import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { obDb, getOnboarding, saveAnswer, logEvent } from "@/lib/onboarding";
import { ITEM } from "@/lib/onboarding-items";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; key: string }> };

/** The host fills in or corrects an item. */
export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id, key } = await ctx.params;
  const t = await obDb(me.account_id);
  const o = await getOnboarding(t, id);
  const status = await saveAnswer(t, o, key, await req.json().catch(() => ({})), { who: me.name, host: true });
  return json({ status });
});

/** Approve an item, or send it back to the landlord with a note. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id, key } = await ctx.params;
  const item = ITEM[key];
  const t = await obDb(me.account_id);
  const o = await getOnboarding(t, id);
  if (!item || !o.items.includes(key)) bad("That item isn't on this checklist.", 404);
  const b = await req.json().catch(() => ({}));
  if (b.action === "approve") {
    const r = await t`update onboarding_answers set status = 'approved', host_note = '', updated_at = now() where onboarding_id = ${id} and item_key = ${key} and status in ('submitted','changes','approved')`;
    if (!r.count) bad("There's nothing to approve yet.");
    await logEvent(t, id, me.name, `Approved: ${item.title}`);
  } else if (b.action === "changes") {
    const note = str(b.note, 600, "What needs changing");
    await t`insert into onboarding_answers (onboarding_id, item_key, status, host_note, updated_by) values (${id}, ${key}, 'changes', ${note}, ${me.name})
      on conflict (onboarding_id, item_key) do update set status = 'changes', host_note = excluded.host_note, updated_at = now()`;
    await t`update onboardings set status = case when status = 'submitted' then 'sent' else status end, updated_at = now() where id = ${id}`;
    await logEvent(t, id, me.name, `Asked for changes: ${item.title}. "${note}"`);
  } else bad("Unknown action.");
  return json({ ok: true });
});
