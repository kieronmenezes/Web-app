import { after } from "next/server";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { addMessage, staffIssue, issueDb } from "@/lib/issues";
import { alertAssigned } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Assign a job to a technician (or take it yourself). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { maintenance: true });
  const { id } = await ctx.params;
  const issue = await staffIssue(id, me);
  if (issue.status === "fixed" || issue.status === "resolved") bad("This job is closed. Reopen it first.", 409);
  const body = await req.json().catch(() => ({}));
  const techId = typeof body.techId === "string" ? body.techId : me.id;
  // Maintenance-only logins can take a job themselves but not hand it to someone else.
  if (me.maintenance_only && techId !== me.id) bad("Only the host's team can give a job to someone else.", 403);
  const s = await db();
  const [tech] = await s<{ id: string; name: string; phone: string }[]>`select id, name, phone from technicians where id = ${techId} and account_id = ${me.account_id} and active and not cleaning_only`;
  if (!tech) bad("Choose an active team member.");
  const t = await issueDb(issue);
  await t`update issues set assigned_tech_id = ${tech.id}, assigned_at = now(),
    status = case when status in ('troubleshooting', 'escalated') then 'assigned' else status end,
    escalated_at = coalesce(escalated_at, now()), updated_at = now() where id = ${id}`;
  const first = tech.name.split(/\s+/)[0];
  await addMessage(issue, "system", `${first} from the maintenance team is handling this.`);
  if (tech.id !== me.id) after(() => alertAssigned({ id, ref: issue.ref, property: issue.property_name, title: issue.title, accountId: issue.account_id }, tech));
  return json({ ok: true });
});
