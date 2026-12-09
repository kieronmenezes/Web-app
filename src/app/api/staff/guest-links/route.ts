import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { guestOrigin } from "@/lib/domains";

export const dynamic = "force-dynamic";

/** The web address guest report links start with (the same one the QR codes open). */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  const s = await db();
  const [a] = await s<{ subdomain: string | null }[]>`select subdomain from accounts where id = ${me.account_id}`;
  return json({ origin: guestOrigin(a?.subdomain ?? null, req) });
});
