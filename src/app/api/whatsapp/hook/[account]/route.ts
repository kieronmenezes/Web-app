import { handle } from "@/lib/http";
import { receive, verifiedHook } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ok = () => new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response></Response>", { headers: { "Content-Type": "text/xml" } });

/** Twilio calls this when a guest sends the host's WhatsApp number a message. Signed with the host's auth token. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ account: string }> }) => {
  const { account } = await ctx.params;
  const { params } = await verifiedHook(req, account, `/api/whatsapp/hook/${account}`);
  // Twilio sends delivery updates here too if the sender's status address is set to this one.
  if (params.MessageStatus && !params.Body && !params.NumMedia && params.SmsStatus !== "received") {
    const { statusUpdate } = await import("@/lib/whatsapp");
    await statusUpdate(account, params);
  } else await receive(account, params);
  return ok();
});
