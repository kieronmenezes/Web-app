import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { auditHistory, runPropertyAudit } from "@/lib/audit-properties";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Past runs of the property controls check. Admins only. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json({ runs: (await auditHistory(me.account_id)).map((r) => ({ id: r.id, at: r.created_at, ...r.report })) });
});

/** Runs the property controls check now, signed in as the person running it, on throwaway listings it deletes after. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const origin = new URL(req.url).origin;
  return json(await runPropertyAudit(origin, req.headers.get("cookie") ?? "", me.account_id, me.name));
});
