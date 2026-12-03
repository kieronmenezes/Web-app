import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { obDb, getOnboarding, answersOf, filesOf, filesFor, summarise, logEvent, currentLink } from "@/lib/onboarding";
import { ITEM } from "@/lib/onboarding-items";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  const t = await obDb(me.account_id);
  const o = await getOnboarding(t, id);
  if (o.unseen) await t`update onboardings set unseen = false where id = ${id}`;
  const [answers, files] = await Promise.all([answersOf(t, id), filesOf(t, id)]);
  const events = await t`select who, text, at from onboarding_events where onboarding_id = ${id} order by at desc limit 60`;
  const s = await db();
  const properties = await s<{ id: string; name: string }[]>`select id, name from properties where account_id = ${me.account_id} order by name`;
  const { token_hash: _h, token_enc: _e, ...safe } = o;
  return json({
    onboarding: { ...safe, property: properties.find((p) => p.id === o.property_id)?.name ?? null },
    link: await currentLink(me.account_id, o),
    answers: Object.fromEntries(answers.map((a) => [a.item_key, a])),
    files: filesFor(me.account_id, files),
    summary: summarise(o, answers, files),
    events, properties,
  });
});

/** Edits the details, the checklist, or archives / restores it. */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  const t = await obDb(me.account_id);
  const o = await getOnboarding(t, id);
  const b = await req.json().catch(() => ({}));
  const set: Record<string, unknown> = {};
  const text: [string, string, number][] = [["name", "name", 120], ["address", "address", 300], ["city", "city", 80], ["postcode", "postcode", 12],
    ["contactName", "contact_name", 120], ["company", "contact_company", 120], ["email", "contact_email", 200], ["phone", "contact_phone", 30], ["note", "note", 1000]];
  for (const [k, col, max] of text) if (k in b) set[col] = str(b[k], max, k, k === "name");
  if ("due" in b) set.due_date = typeof b.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
  if (Array.isArray(b.items)) {
    const items = [...new Set((b.items as unknown[]).map(String).filter((k) => ITEM[k]))];
    if (!items.length) bad("Keep at least one thing on the checklist.");
    set.items = items;
  }
  if (b.archive === true) set.status = "archived";
  if (b.archive === false) set.status = o.property_id && o.live_at ? "live" : o.submitted_at ? "submitted" : o.sent_at ? "sent" : "draft";
  if (!Object.keys(set).length) bad("Nothing to change.");
  await t`update onboardings set ${t(set)}, updated_at = now() where id = ${id}`;
  if (b.archive === true) await logEvent(t, id, me.name, "Archived");
  else if (b.archive === false) await logEvent(t, id, me.name, "Restored from the archive");
  else if (set.items) await logEvent(t, id, me.name, "Changed the checklist");
  return json({ ok: true });
});
