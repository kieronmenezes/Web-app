import { handle, bad } from "@/lib/http";
import { fileSigOk, readFile } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A photo or video the team sent, for WhatsApp (Twilio) to collect. Only works with its signed link. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const account = q.get("a") ?? "", sig = q.get("sig") ?? "";
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(id) || !uuid.test(account) || !fileSigOk(id, account, sig)) bad("File not found.", 404);
  return readFile(account, id, req.headers.get("range"));
});
