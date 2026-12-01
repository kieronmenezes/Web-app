import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { PORTALS } from "@/lib/portals";

export const dynamic = "force-dynamic";

const UPCOMING = PORTALS.filter((p) => !p.live).map((p) => p.key as string);

/** Which upcoming portals this host has asked about. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { allowInactive: true });
  const s = await db();
  const rows = await s<{ portal: string }[]>`select portal from portal_interest where account_id = ${me.account_id}`;
  return json({ portals: rows.map((r) => r.portal) });
});

/** A host registers (or withdraws) interest in an upcoming portal. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { allowInactive: true });
  const body = await req.json().catch(() => ({}));
  const portal = String(body.portal);
  if (!UPCOMING.includes(portal)) bad("Unknown portal.");
  const s = await db();
  if (body.interested === false) await s`delete from portal_interest where account_id = ${me.account_id} and portal = ${portal}`;
  else await s`insert into portal_interest (account_id, portal, tech_id) values (${me.account_id}, ${portal}, ${me.id}) on conflict do nothing`;
  return json({ ok: true });
});
