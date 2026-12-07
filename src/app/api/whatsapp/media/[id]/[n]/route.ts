import { requireStaff } from "@/lib/auth";
import { handle, bad } from "@/lib/http";
import { fetchMedia, readFile } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A photo or file in a WhatsApp chat: the guest's (fetched with the host's Twilio key) or one the team sent. Team only. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string; n: string }> }) => {
  const me = await requireStaff();
  const { id, n } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d$/.test(n)) bad("File not found.", 404);
  const f = await fetchMedia(me.account_id, id, Number(n));
  if (typeof f.file === "string") return readFile(me.account_id, f.file, req.headers.get("range"));
  const safe = /^(image|video|audio)\//.test(f.type) || f.type === "application/pdf";
  return new Response(f.body, { headers: {
    "Content-Type": safe ? f.type : "application/octet-stream", "Cache-Control": "private, max-age=3600",
    "Content-Disposition": safe ? "inline" : "attachment", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
  } });
});
