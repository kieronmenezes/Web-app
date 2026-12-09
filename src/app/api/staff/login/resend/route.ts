import { handle, json } from "@/lib/http";
import { resendCode } from "@/lib/mfa";

export const dynamic = "force-dynamic";

/** { ticket }: emails a fresh code for the same sign-in. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  return json({ mfa: true, ...(await resendCode(b.ticket)) });
});
