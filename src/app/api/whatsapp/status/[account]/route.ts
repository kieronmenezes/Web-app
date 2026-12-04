import { handle } from "@/lib/http";
import { statusUpdate, verifiedHook } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** Twilio calls this as a sent message is delivered, read, or fails. Signed with the host's auth token. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ account: string }> }) => {
  const { account } = await ctx.params;
  const { params } = await verifiedHook(req, account, `/api/whatsapp/status/${account}`);
  await statusUpdate(account, params);
  return new Response(null, { status: 204 });
});
