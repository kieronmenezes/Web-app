import { checkPassword } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { accountForRequest } from "@/lib/domains";
import { ldb, startLandlordSession } from "@/lib/landlords";

export const dynamic = "force-dynamic";
const DUMMY = "$2b$11$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali";

/** Landlord sign-in with email and password. On a host's own address, only that host's landlords can sign in. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const email = str(b.email, 200, "Email").toLowerCase();
  const password = str(b.password, 200, "Password");
  const here = await accountForRequest(req);
  const s = await ldb();
  const rows = await s<{ id: string; password_hash: string }[]>`select id, password_hash from landlords
    where lower(email) = ${email} and active and password_hash is not null ${here ? s`and account_id = ${here.id}` : s``}
    order by last_login_at desc nulls last limit 10`;
  if (!rows.length) await checkPassword(password, DUMMY);
  for (const r of rows) if (await checkPassword(password, r.password_hash)) { await startLandlordSession(r.id, req); return json({ ok: true }); }
  bad("That email and password don't match. Check them and try again.", 401);
});
