import { randomUUID } from "node:crypto";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { accountProperties, channelDb } from "@/lib/channels";
import { openSiteNights, pushListingNow } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/**
 * Unblock all or some nights of a blocked period.
 * - Blocks added in TrustiHost: removed (or shortened/split); the booking sites are reopened by the calendar push.
 * - Nights closed on the booking site itself (Airbnb etc.): opened on the site through Repull, then removed here.
 * Body: { from?: "YYYY-MM-DD", to?: "YYYY-MM-DD" } — `to` is the first night that stays blocked (like a check-out). Default: the whole block.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Block not found.", 404);
  const body = await req.json().catch(() => ({})) as { from?: unknown; to?: unknown };
  const props = await accountProperties(me.account_id);
  const t = await channelDb(me.account_id);
  const [b] = await t<{ id: string; property_id: string; source: string; external_id: string | null; channel: string; kind: string; ci: string; co: string; note: string | null }[]>`
    select id, property_id, source, external_id, channel, kind, note, to_char(check_in, 'YYYY-MM-DD') as ci, to_char(check_out, 'YYYY-MM-DD') as co
    from bookings where id = ${id} and property_id = any(${props.map((p) => p.id)})`;
  if (!b || b.kind !== "blocked") bad("Block not found.", 404);
  const siteBlock = b.source === "repull" && (b.external_id ?? "").startsWith("cal:");
  if (b.source !== "manual" && !siteBlock) {
    bad(b.source === "ical"
      ? "These dates come from another site's calendar link. Unblock them on that site and they'll open here at the next sync."
      : "This is an owner stay or hold made on the booking site. Cancel it there and the dates will open here.", 400);
  }
  if (siteBlock && !me.is_admin) bad("Only an admin can open nights on the booking sites.", 403);
  const today = new Date().toISOString().slice(0, 10);
  let from = typeof body.from === "string" && DAY.test(body.from) ? body.from : b.ci;
  let to = typeof body.to === "string" && DAY.test(body.to) ? body.to : b.co;
  if (from < b.ci) from = b.ci;
  if (to > b.co) to = b.co;
  if (siteBlock && from < today) from = today;
  if (to <= from) bad("Choose at least one night inside this block to unblock.");
  const dates: string[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) dates.push(d);

  const site = siteBlock ? await openSiteNights(me.account_id, b.property_id, dates) : null;

  // What's left of the block: the nights before `from` and from `to` onwards.
  const left = [[b.ci, from], [to, b.co]].filter(([a, z]) => a < z);
  await t.begin(async (tx) => {
    await tx`delete from bookings where id = ${b.id}`;
    for (const [a, z] of left) {
      await tx`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, note)
        values (${b.property_id}, ${b.channel}, ${b.source}, ${siteBlock ? "cal:" + a : randomUUID()}, ${a}, ${z}, 'blocked', ${b.note})
        ${siteBlock ? tx`on conflict (property_id, source, external_id) do update set check_out = excluded.check_out, kind = 'blocked', updated_at = now()` : tx``}`;
    }
  });
  // A block made in TrustiHost: reopen the nights on the booking sites now and check Airbnb shows them open.
  const manual = siteBlock ? null : await pushListingNow(me.account_id, b.property_id, from, to, false);
  return json({ ok: true, opened: dates.length, site: siteBlock, airbnb: site?.airbnb ?? null, airbnbError: site?.airbnbError ?? manual?.sitesError ?? null, stillClosed: site?.stillClosed ?? manual?.airbnbOff ?? null });
});
