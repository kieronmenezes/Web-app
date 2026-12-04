import { db } from "@/lib/db";
import { requireStaff, hashPassword } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Change a team member's details, alerts, admin rights, password, or deactivate them. Members can edit themselves. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true });
  const { id } = await ctx.params;
  if (!me.is_admin && me.id !== id) bad("Only an admin can change other team members.", 403);
  const body = await req.json().catch(() => ({}));
  const s = await db();
  const [cur] = await s`select * from technicians where id = ${id} and account_id = ${me.account_id}`;
  if (!cur) bad("That team member doesn't exist.", 404);
  const name = body.name !== undefined ? str(body.name, 80, "Name") : cur.name;
  let phone = body.phone !== undefined ? str(body.phone, 30, "Mobile number", false).replace(/[\s-]/g, "") : cur.phone;
  if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) bad("Enter the mobile number in international format, like +447700900123.");
  const receiveAlerts = typeof body.receiveAlerts === "boolean" ? body.receiveAlerts : cur.receive_alerts;
  const isAdmin = me.is_admin && typeof body.isAdmin === "boolean" ? body.isAdmin : cur.is_admin;
  const active = me.is_admin && typeof body.active === "boolean" ? body.active : cur.active;
  const cleaningOnly = me.is_admin && me.id !== id && typeof body.cleaningOnly === "boolean" ? body.cleaningOnly : cur.cleaning_only;
  const maintenanceOnly = !cleaningOnly && (me.is_admin && me.id !== id && typeof body.maintenanceOnly === "boolean" ? body.maintenanceOnly : cur.maintenance_only);
  const ownJobsOnly = maintenanceOnly && (me.is_admin && me.id !== id && typeof body.ownJobsOnly === "boolean" ? body.ownJobsOnly : cur.own_jobs_only);
  const isCleaner = !maintenanceOnly && (cleaningOnly || (me.is_admin && typeof body.isCleaner === "boolean" ? body.isCleaner : cur.is_cleaner));
  if (me.id === id && (!isAdmin && cur.is_admin || !active)) bad("You can't remove your own admin rights or deactivate yourself.");
  let hash = cur.password_hash;
  if (body.password) {
    const pw = str(body.password, 200, "Password");
    if (pw.length < 10) bad("Use a password of at least 10 characters.");
    hash = await hashPassword(pw);
  }
  phone = phone || "";
  await s`update technicians set name = ${name}, phone = ${phone}, receive_alerts = ${receiveAlerts}, is_admin = ${isAdmin && !cleaningOnly && !maintenanceOnly}, active = ${active}, is_cleaner = ${isCleaner}, cleaning_only = ${cleaningOnly}, maintenance_only = ${maintenanceOnly}, own_jobs_only = ${ownJobsOnly}, password_hash = ${hash} where id = ${id}`;
  return json({ ok: true });
});
