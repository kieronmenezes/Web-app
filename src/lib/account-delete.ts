import { randomBytes } from "node:crypto";
import { db } from "./db";
import { getAccount, stripe } from "./billing";
import { hostsOf, send } from "./notifications";
import { HttpError } from "./auth";
import type { Staff } from "./auth";

/*
 * "Delete my account" (Apple requires it in any app with accounts).
 * - A team member, or an admin who isn't the last one: their login is removed straight away.
 * - The last admin: the whole TrustiHost account closes. The subscription is cancelled at once, every login stops
 *   working, and the TrustiHost owner is told to remove the account's data within 30 days (see /privacy).
 */
let ready: Promise<unknown> | null = null;
async function schema() {
  const s = await db();
  ready ??= s.unsafe(`alter table accounts add column if not exists deletion_requested_at timestamptz`).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

/** What "Delete my account" will do for this person. */
export async function deletionScope(me: Staff): Promise<"login" | "account"> {
  if (me.is_owner) return "login";
  if (!me.is_admin) return "login";
  const s = await db();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from technicians where account_id = ${me.account_id} and is_admin and active and id <> ${me.id}`;
  return n > 0 ? "login" : "account";
}

/** Removes one login's personal details and stops it working. */
async function eraseLogin(id: string) {
  const s = await db();
  await s`update technicians set active = false, name = 'Deleted user', email = ${`deleted-${id}@deleted.invalid`}, phone = '',
    password_hash = ${randomBytes(32).toString("hex")}, password_changed_at = now() where id = ${id}`;
}

export async function deleteMyAccount(me: Staff): Promise<{ scope: "login" | "account" }> {
  const scope = await deletionScope(me);
  if (scope === "login") {
    if (me.is_owner && me.is_admin) {
      const s = await db();
      const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from technicians where account_id = ${me.account_id} and is_admin and active and id <> ${me.id}`;
      if (!n) throw new HttpError(400, "You're the only admin of the TrustiHost owner account, so it can't be deleted here.");
    }
    await eraseLogin(me.id);
    return { scope };
  }
  const s = await schema();
  const a = await getAccount(me.account_id);
  if (!a) throw new HttpError(404, "Account not found.");
  // Stop billing first: cancel the subscription straight away.
  if (a.stripe_subscription_id) {
    try { await stripe().subscriptions.cancel(a.stripe_subscription_id); }
    catch (e) { if (!/No such subscription|already been canceled|canceled/i.test((e as Error).message)) throw new HttpError(502, "Couldn't cancel your subscription with Stripe just now. Please try again in a minute."); }
  }
  await s`update accounts set deletion_requested_at = now(), plan_status = 'canceled' where id = ${a.id}`;
  for (const t of await s<{ id: string }[]>`select id from technicians where account_id = ${a.id}`) await eraseLogin(t.id);
  // Tell the TrustiHost owner to remove the data.
  const [owner] = await s<{ id: string }[]>`select id from accounts where is_owner limit 1`;
  if (owner) {
    await send(owner.id, await hostsOf(owner.id), {
      kind: "account_deletion", url: "/owner",
      title: `Account deleted: ${a.name}`,
      body: `${a.name} deleted their TrustiHost account from the app. Billing is cancelled and all logins are closed. Remove their data within 30 days (privacy policy).`,
      dedupe: `delete:${a.id}`,
    }).catch((e) => console.error("account deletion notice failed", e));
  }
  return { scope };
}
