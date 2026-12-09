import { db } from "@/lib/db";
import { hashPrint, startSession } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { checkCode, trustBrowser } from "@/lib/mfa";

export const dynamic = "force-dynamic";

/** { ticket, code }: the 6-digit code we emailed. Signs the host in and remembers this browser for 7 days. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const code = String(b.code ?? "").replace(/\D/g, "");
  if (code.length !== 6) bad("Enter the 6-digit code from the email.");
  const techId = await checkCode(b.ticket, code);
  const s = await db();
  const [t] = await s<{ password_hash: string }[]>`select password_hash from technicians where id = ${techId} and active`;
  if (!t) bad("This login has been switched off. Ask your admin.", 403);
  const at = Date.now();
  await startSession(techId, req, undefined, at);
  await trustBrowser(techId, hashPrint(t.password_hash), at, req);
  await s`update technicians set last_login_at = now() where id = ${techId}`;
  return json({ ok: true });
});
