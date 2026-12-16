import { requireOwner } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { createLead, importLeads, listLeads } from "@/lib/leads";
import { PLANS } from "@/lib/plans";

export const dynamic = "force-dynamic";

/** Owner only: every lead, plus the Pro price per listing (for the pipeline value). */
export const GET = handle(async () => {
  await requireOwner();
  return json({ leads: await listLeads(), proPence: PLANS.find((p) => p.key === "pro")?.pence ?? 0 });
});

/** { lead: {...} } adds one lead; { leads: [...] } imports many (from the agents' leads.csv). */
export const POST = handle(async (req: Request) => {
  const me = await requireOwner();
  const b = await req.json().catch(() => ({})) as { lead?: Record<string, unknown>; leads?: unknown };
  if (b.lead && typeof b.lead === "object") return json({ id: await createLead(b.lead, me.name) }, 201);
  if (!Array.isArray(b.leads) || !b.leads.length) bad("Nothing to import.");
  return json(await importLeads(b.leads.filter((x): x is Record<string, unknown> => !!x && typeof x === "object"), me.name));
});
