import { endSession } from "@/lib/auth";
import { handle, json } from "@/lib/http";

export const POST = handle(async (req: Request) => {
  await endSession(req);
  return json({ ok: true });
});
