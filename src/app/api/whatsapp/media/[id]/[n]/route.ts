import { requireStaff } from "@/lib/auth";
import { handle, bad } from "@/lib/http";
import { fetchMedia } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** A photo or file a guest sent on WhatsApp, fetched with the host's Twilio key. Team only. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string; n: string }> }) => {
  const me = await requireStaff();
  const { id, n } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d$/.test(n)) bad("File not found.", 404);
  const f = await fetchMedia(me.account_id, id, Number(n));
  const safe = /^(image|video|audio)\//.test(f.type) || f.type === "application/pdf";
  return new Response(f.body, { headers: {
    "Content-Type": safe ? f.type : "application/octet-stream", "Cache-Control": "private, max-age=3600",
    "Content-Disposition": safe ? "inline" : "attachment", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
  } });
});
