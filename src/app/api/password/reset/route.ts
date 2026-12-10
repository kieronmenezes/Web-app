import { handle, json, str } from "@/lib/http";
import { checkReset, finishReset } from "@/lib/password-reset";

export const dynamic = "force-dynamic";

/** Checks a reset link before showing the form. */
export const GET = handle(async (req: Request) => json(await checkReset(new URL(req.url).searchParams.get("t") ?? "")));

/** Sets the new password. They then sign in with it. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  return json(await finishReset(str(b.token, 200, "Link"), String(b.password ?? "")));
});
