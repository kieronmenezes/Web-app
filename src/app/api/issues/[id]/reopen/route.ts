import { after } from "next/server";
import { db } from "@/lib/db";
import { handle, json, bad } from "@/lib/http";
import { addMessage, guestIssue, guestToken } from "@/lib/issues";
import { alertEscalated } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Guest says the problem came back: straight to the team's queue. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const issue = await guestIssue(id, guestToken(req));
  if (issue.status !== "fixed" && issue.status !== "resolved") bad("This report is still open.", 409);
  const s = await db();
  await s`update issues set status = 'escalated', escalated_at = now(), closed_at = null, assigned_tech_id = null, rating = null, rating_comment = null, updated_at = now() where id = ${id}`;
  await addMessage(issue, "system", "The guest says the problem is back. Sent to the maintenance team again.");
  after(() => alertEscalated({ id, ref: issue.ref, property: issue.property_name, title: "Reopened: " + issue.title, entry: issue.entry_permission, availability: issue.availability, accountId: issue.account_id }));
  return json({ ok: true });
});
