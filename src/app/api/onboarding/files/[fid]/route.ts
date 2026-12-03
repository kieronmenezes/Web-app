import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { obDb, fileSigOk, logEvent } from "@/lib/onboarding";
import { tenantDb } from "@/lib/tenant";
import { ITEM } from "@/lib/onboarding-items";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ fid: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

/** Serves a file to anyone holding its short-lived signed link (only handed to the host's team and the landlord). */
export const GET = handle(async (req: Request, ctx: Ctx) => {
  const { fid } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const a = q.get("a") ?? "", exp = Number(q.get("e")), sig = q.get("sig") ?? "";
  if (!UUID.test(fid) || !UUID.test(a) || !fileSigOk(a, fid, exp, sig)) bad("This file link has expired. Reload the page and try again.", 404);
  const t = await tenantDb(a);
  const [f] = await t<{ name: string; mime: string; data: Buffer }[]>`select name, mime, data from onboarding_files where id = ${fid}`;
  if (!f) bad("File not found.", 404);
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${q.get("dl") ? "attachment" : "inline"}; filename="${f.name.replace(/"/g, "")}"`,
      // PDFs open in the browser's own viewer, which a strict policy would block; images get the strict one.
      ...(f.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" }),
    },
  });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { fid } = await ctx.params;
  if (!UUID.test(fid)) bad("File not found.", 404);
  const t = await obDb(me.account_id);
  const [f] = await t<{ onboarding_id: string; item_key: string; name: string }[]>`delete from onboarding_files where id = ${fid} returning onboarding_id, item_key, name`;
  if (!f) bad("File not found.", 404);
  await logEvent(t, f.onboarding_id, me.name, `Removed ${f.name} from ${ITEM[f.item_key]?.title ?? f.item_key}`);
  return json({ ok: true });
});
