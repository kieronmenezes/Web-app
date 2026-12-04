import { db } from "@/lib/db";
import { requireStaff, hashPassword } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { tenantDb } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const me = await requireStaff();
  const s = await db();
  const team = await s`
    select t.id, t.name, t.email, t.phone, t.is_admin, t.receive_alerts, t.active, t.is_cleaner, t.cleaning_only, t.maintenance_only, t.own_jobs_only
    from technicians t where t.account_id = ${me.account_id} order by t.active desc, t.name`;
  const td = await tenantDb(me.account_id);
  const ids = team.map((t) => t.id as string);
  const counts = ids.length ? await td<{ tech: string; n: number }[]>`
    select assigned_tech_id as tech, count(*)::int as n from issues where assigned_tech_id = any(${ids}) and status in ('assigned','on_the_way') group by 1` : [];
  const open = new Map(counts.map((c) => [c.tech, c.n]));
  return json({ team: team.map((t) => ({ ...t, open_jobs: open.get(t.id as string) ?? 0 })) });
});

/**
 * Admin adds a team member with a starting password to pass on to them.
 * A cleaner who already works for another TrustiHost host keeps their usual sign-in: they get a login at this host
 * with the same email and password, and see this host's cleans next to their others.
 */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const body = await req.json().catch(() => ({}));
  const name = str(body.name, 80, "Name");
  const email = str(body.email, 200, "Email").toLowerCase();
  const phone = str(body.phone, 30, "Mobile number", false).replace(/[\s-]/g, "");
  const cleaningOnly = body.cleaningOnly === true;
  const maintenanceOnly = !cleaningOnly && body.maintenanceOnly === true;
  const ownJobsOnly = maintenanceOnly && body.ownJobsOnly === true;
  if (!/^\S+@\S+\.\S+$/.test(email)) bad("Enter a valid email address.");
  if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) bad("Enter the mobile number in international format, like +447700900123.");
  const s = await db();
  const same = await s<{ account_id: string; cleaning_only: boolean; maintenance_only: boolean; password_hash: string }[]>`
    select account_id, cleaning_only, maintenance_only, password_hash from technicians where lower(email) = ${email} order by active desc, last_login_at desc nulls last`;
  // Cleaners and maintenance companies can work for several hosts under one email; everyone else needs their own.
  if (!cleaningOnly && !maintenanceOnly && same.length) bad("That email is already used by a TrustiHost account. Each person needs their own email.", 409);
  if (same.some((t) => t.account_id === me.account_id)) bad(`That ${maintenanceOnly ? "person" : "cleaner"} is already on your team.`, 409);
  if (same.some((t) => !t.cleaning_only && !t.maintenance_only)) bad(`That email belongs to a host's own TrustiHost login. Ask them for the email they use for ${maintenanceOnly ? "maintenance" : "cleaning"} work.`, 409);
  if (maintenanceOnly && same.some((t) => t.cleaning_only)) bad("That email is used for a cleaning login. Use a different email for maintenance work.", 409);
  if (cleaningOnly && same.some((t) => t.maintenance_only)) bad("That email is used for a maintenance login. Use a different email for cleaning work.", 409);
  const existing = same[0];
  let hash: string;
  if (existing) hash = existing.password_hash;
  else {
    const password = str(body.password, 200, "Starting password");
    if (password.length < 10) bad("Use a starting password of at least 10 characters.");
    hash = await hashPassword(password);
  }
  // A cleaning-only login (e.g. a cleaning company) is a cleaner, never an admin, and doesn't get maintenance alerts.
  // A maintenance-only login is never an admin or a cleaner. If they only see their own jobs, they don't get alerts for every new report.
  const [t] = await s`insert into technicians (account_id, name, email, phone, password_hash, is_admin, is_cleaner, cleaning_only, maintenance_only, own_jobs_only, receive_alerts)
    values (${me.account_id}, ${name}, ${email}, ${phone}, ${hash}, ${!cleaningOnly && !maintenanceOnly && body.isAdmin === true}, ${!maintenanceOnly && (cleaningOnly || body.isCleaner === true)}, ${cleaningOnly}, ${maintenanceOnly}, ${ownJobsOnly}, ${!cleaningOnly && !ownJobsOnly}) returning id`;
  return json({ id: t.id, existing: !!existing }, 201);
});
