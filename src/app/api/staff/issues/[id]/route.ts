import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { staffIssue, staffView } from "@/lib/issues";
import { siteInfo } from "@/lib/property-profile-server";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { maintenance: true });
  const { id } = await ctx.params;
  const issue = await staffIssue(id, me);
  // Codes go to admins and to whoever the job is given to, so they're not on every phone in the team.
  const site = await siteInfo(issue.property_id, me.is_admin || issue.assigned_tech_id === me.id).catch(() => null);
  return json({ issue: { ...(await staffView(issue)), site } });
});
