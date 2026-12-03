import { handle, json, bad } from "@/lib/http";
import { landlordAccess, answersOf, filesOf, filesFor, summarise, logEvent } from "@/lib/onboarding";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const tok = (req: Request) => req.headers.get("x-guest-token");

/** What the landlord (or agent) sees through their private link. */
export const GET = handle(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { accountId, t, o, host } = await landlordAccess(id, tok(req));
  if (!o.opened_at) {
    await t`update onboardings set opened_at = now(), unseen = true where id = ${id}`;
    await logEvent(t, id, o.contact_name || "Landlord", "Opened the link for the first time");
  }
  const [answers, files] = await Promise.all([answersOf(t, id), filesOf(t, id)]);
  const sum = summarise(o, answers, files);
  return json({
    host, onboarding: { name: o.name, address: o.address, city: o.city, postcode: o.postcode, source: o.source, contact_name: o.contact_name, items: o.items, note: o.note, due_date: o.due_date, submitted_at: o.submitted_at, status: o.status },
    answers: Object.fromEntries(answers.map(({ updated_by: _u, ...a }) => [a.item_key, a])),
    files: filesFor(accountId, files).map((f) => ({ id: f.id, item_key: f.item_key, name: f.name, mime: f.mime, size: f.size, url: f.url, mine: f.uploaded_by.startsWith("landlord:") })),
    summary: { total: sum.total, provided: sum.provided, approved: sum.approved, progress: sum.progress },
  });
});

/** "Send to the host": tells the host everything's ready to review. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { t, o } = await landlordAccess(id, tok(req));
  const b = await req.json().catch(() => ({}));
  if (b.action !== "submit") bad("Unknown action.");
  await t`update onboardings set status = case when status in ('draft','sent','submitted') then 'submitted' else status end, submitted_at = now(), unseen = true, updated_at = now() where id = ${id}`;
  await logEvent(t, id, o.contact_name || "Landlord", "Sent everything over for review");
  return json({ ok: true });
});
