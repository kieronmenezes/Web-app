import { db } from "@/lib/db";
import { handle, json, bad } from "@/lib/http";
import { blobAccess, videosConfigured } from "@/lib/videos";
import { requireReportingOpen } from "@/lib/billing";
import { accountForRequest } from "@/lib/domains";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const { slug } = await ctx.params;
  const s = await db();
  const rows = await s`select id, name, slug, city, account_id from properties where slug = ${slug} and active`;
  if (!rows[0]) bad("We couldn't find that property. Scan the QR code again or choose your property from the list.", 404);
  const here = await accountForRequest(req);
  if (here && here.id !== rows[0].account_id) bad("We couldn't find that property. Scan the QR code again.", 404);
  await requireReportingOpen(rows[0].account_id);
  const [acct] = await s<{ contact_phone: string | null; emergency_phone: string | null }[]>`select contact_phone, emergency_phone from accounts where id = ${rows[0].account_id}`;
  const { account_id: _a, ...property } = rows[0];
  return json({ property, contact: { phone: acct?.contact_phone || null, emergency: acct?.emergency_phone || null }, videos: videosConfigured() ? { access: blobAccess() } : null });
});
