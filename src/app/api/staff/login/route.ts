import { db } from "@/lib/db";
import { checkPassword, hashPrint, startSession } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { accountForRequest } from "@/lib/domains";
import { needsMfa, sendCode, skipsMfa, trustedAt } from "@/lib/mfa";

export const dynamic = "force-dynamic";

const DUMMY = "$2b$11$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali";

/**
 * Email and password sign-in. A cleaner who works for several hosts has a login at each host under the same email:
 * every one the password matches is opened together, so they see all their hosts' cleans at once.
 */
export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const email = str(body.email, 200, "Email").toLowerCase();
  const password = str(body.password, 200, "Password");
  const s = await db();
  const here = await accountForRequest(req);
  const rows = await s<{ id: string; password_hash: string; account_id: string; cleaning_only: boolean; maintenance_only: boolean }[]>`
    select id, password_hash, account_id, cleaning_only, maintenance_only from technicians where lower(email) = ${email} and active order by last_login_at desc nulls last limit 12`;
  // Same message and similar timing whether or not the email exists.
  const ok: (typeof rows)[number][] = [];
  if (!rows.length) await checkPassword(password, DUMMY);
  for (const r of rows) if (await checkPassword(password, r.password_hash)) ok.push(r);
  if (!ok.length) bad("That email and password don't match. Check them and try again.", 401);
  const mine = here ? ok.filter((r) => r.account_id === here.id) : ok;
  if (!mine.length) bad(`This sign-in page is for ${here!.name}. Sign in at your own TrustiHost address.`, 403);
  // A host's own login always wins; otherwise open every cleaning (or every maintenance) login this password matched.
  const main = mine.find((r) => !r.cleaning_only && !r.maintenance_only);
  const first = main ?? mine[0];
  const crew = main ? [] : mine.filter((r) => r.maintenance_only === first.maintenance_only).map((r) => r.id);
  // Hosts: the first sign-in confirms their email with a code, then a new code once a week (this browser is remembered between).
  if (needsMfa(first) && !skipsMfa(email)) {
    const at = await trustedAt(first.id, hashPrint(first.password_hash));
    if (!at) return json({ mfa: true, ...(await sendCode(first.id)) });
    await startSession(first.id, req, undefined, at);
    await s`update technicians set last_login_at = now() where id = ${first.id}`;
    return json({ ok: true });
  }
  await startSession(first.id, req, crew.length ? { via: "password", email, ids: crew, fps: [...new Set(mine.filter((r) => crew.includes(r.id)).map((r) => hashPrint(r.password_hash)))] } : undefined);
  await s`update technicians set last_login_at = now() where id = ${first.id}`;
  return json({ ok: true });
});
