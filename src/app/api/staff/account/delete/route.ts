import { randomUUID } from "crypto";
import { requireStaff, checkPassword, endSession } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { billingConfigured, stripe } from "@/lib/billing";

export const dynamic = "force-dynamic";

/**
 * Delete my account (App Store rule 5.1.1(v)): anyone signed in can delete their own login, from Settings.
 * If they're the last admin of a host's business, the whole business account is closed: the subscription is cancelled,
 * every login is switched off and personal details are wiped now, and the rest of the business's data is erased within 30 days.
 */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { allowInactive: true, cleaning: true, maintenance: true });
  const b = await req.json().catch(() => ({}));
  if (String(b.confirm ?? "").trim().toUpperCase() !== "DELETE") bad("Type DELETE to confirm.");
  const s = await db();
  const [row] = await s<{ password_hash: string }[]>`select password_hash from technicians where id = ${me.id}`;
  if (!row || !(await checkPassword(String(b.password ?? ""), row.password_hash))) bad("That password isn't right.", 403);
  if (me.is_owner) bad("This is the TrustiHost owner account, so it can't be deleted here.", 403);
  await s`create table if not exists account_deletions (id uuid primary key default gen_random_uuid(), account_id uuid, login_id uuid, whole_account boolean not null, requested_at timestamptz not null default now(), erase_by timestamptz not null default now() + interval '30 days')`;

  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from technicians where account_id = ${me.account_id} and is_admin and active and id <> ${me.id}`;
  const whole = me.is_admin && n === 0;
  const wipe = (id: string) => s`update technicians set active = false, name = 'Deleted user', email = ${`deleted-${randomUUID()}@deleted.trustihost.com`}, phone = '',
    password_hash = ${randomUUID()}, password_changed_at = now() where id = ${id}`;

  if (whole) {
    const [a] = await s<{ stripe_subscription_id: string | null }[]>`select stripe_subscription_id from accounts where id = ${me.account_id}`;
    if (a?.stripe_subscription_id && billingConfigured()) {
      try { await stripe().subscriptions.cancel(a.stripe_subscription_id); } catch (e) { console.warn("delete account: cancel subscription", (e as Error).message); }
    }
    await s`update accounts set plan_status = 'canceled' where id = ${me.account_id}`;
    const logins = await s<{ id: string }[]>`select id from technicians where account_id = ${me.account_id}`;
    for (const l of logins) await wipe(l.id);
  } else await wipe(me.id);

  await s`insert into account_deletions (account_id, login_id, whole_account) values (${me.account_id}, ${me.id}, ${whole})`;
  await endSession(req);
  return json({ ok: true, wholeAccount: whole });
});
