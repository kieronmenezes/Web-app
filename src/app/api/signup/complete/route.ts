import { handle, json, str } from "@/lib/http";
import { completeSignupCheckout } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Back from the card step at sign-up: record the trial, then the host confirms their email and signs in. */
export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const { email } = await completeSignupCheckout(str(body.sessionId, 300, "Session"));
  return json({ ok: true, email });
});
