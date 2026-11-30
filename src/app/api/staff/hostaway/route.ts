import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, str } from "@/lib/http";
import { encrypt } from "@/lib/crypto";

export const dynamic = "force-dynamic";

/** A host saves (or clears) their own Hostaway Account ID and API key. The key is stored encrypted. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const body = await req.json().catch(() => ({}));
  const s = await db();
  if (body.disconnect === true) {
    await s`update accounts set hostaway_account_id = null, hostaway_api_key_enc = null where id = ${me.account_id}`;
    return json({ ok: true });
  }
  const accountId = str(body.accountId, 40, "Hostaway Account ID");
  const apiKey = str(body.apiKey, 400, "Hostaway API key");
  await s`update accounts set hostaway_account_id = ${accountId}, hostaway_api_key_enc = ${encrypt(apiKey)} where id = ${me.account_id}`;
  return json({ ok: true });
});
