import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { rootDomain, siteOrigin, subdomainProblem } from "@/lib/domains";

export const dynamic = "force-dynamic";

type Row = { name: string; subdomain: string | null; contact_phone: string | null; emergency_phone: string | null; alert_mode: string; db_name: string | null; is_owner: boolean };

async function current(accountId: string) {
  const s = await db();
  const [a] = await s<Row[]>`select name, subdomain, contact_phone, emergency_phone, alert_mode, db_name, is_owner from accounts where id = ${accountId}`;
  return {
    name: a.name, subdomain: a.subdomain, contactPhone: a.contact_phone ?? "", emergencyPhone: a.emergency_phone ?? "", alertMode: a.alert_mode,
    address: a.subdomain && rootDomain() ? siteOrigin(a.subdomain) : null, rootDomain: rootDomain(), ownDatabase: !!a.db_name, isOwner: a.is_owner,
  };
}

export const GET = handle(async () => {
  const me = await requireStaff(false, { allowInactive: true });
  return json({ settings: await current(me.account_id) });
});

const PHONE = /^\+?[0-9][0-9\s-]{5,19}$/;

/** Admins change the business name, web address, numbers shown to guests and when the team is texted. */
export const PATCH = handle(async (req: Request) => {
  const me = await requireStaff(true, { allowInactive: true });
  const body = await req.json().catch(() => ({}));
  const s = await db();
  const before = await current(me.account_id);
  const name = body.name !== undefined ? str(body.name, 100, "Business name") : before.name;
  const contact = body.contactPhone !== undefined ? str(body.contactPhone, 25, "Contact number", false) : before.contactPhone;
  const emergency = body.emergencyPhone !== undefined ? str(body.emergencyPhone, 25, "Urgent number", false) : before.emergencyPhone;
  if (contact && !PHONE.test(contact)) bad("Enter the contact number as digits, e.g. +44 20 7946 0000.");
  if (emergency && !PHONE.test(emergency)) bad("Enter the urgent number as digits, e.g. +44 7700 900123.");
  const alertMode = body.alertMode === "escalated" ? "escalated" : body.alertMode === "all" ? "all" : before.alertMode;
  let subdomain = before.subdomain;
  if (body.subdomain !== undefined && body.subdomain !== before.subdomain) {
    const wanted = str(body.subdomain, 30, "Web address").toLowerCase();
    const problem = await subdomainProblem(wanted, me.account_id);
    if (problem) bad(problem, 409);
    subdomain = wanted;
  }
  await s`update accounts set name = ${name}, subdomain = ${subdomain}, contact_phone = ${contact || null}, emergency_phone = ${emergency || null}, alert_mode = ${alertMode} where id = ${me.account_id}`;
  return json({ settings: await current(me.account_id) });
});
