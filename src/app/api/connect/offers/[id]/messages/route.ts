import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { cdb, requireProfile, textHost, type Offer } from "@/lib/connect";
import { redact } from "@/lib/connect-shared";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Only the two hosts on an offer can see or add to its conversation. */
async function party(id: string, accountId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Not found.", 404);
  const s = await cdb();
  const [o] = await s<(Offer & { lister: string; ref: string })[]>`select o.*, l.account_id as lister, l.ref from connect_offers o join connect_listings l on l.id = o.listing_id where o.id = ${id}`;
  if (!o || (o.account_id !== accountId && o.lister !== accountId)) bad("Not found.", 404);
  return { s, o, other: o.account_id === accountId ? o.lister : o.account_id };
}

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  const { s, o } = await party((await ctx.params).id, me.account_id);
  const rows = await s<{ id: number; from_account: string; body: string; hidden: boolean; created_at: Date }[]>`select id, from_account, body, hidden, created_at from connect_messages where offer_id = ${o.id} order by id`;
  return json({ messages: rows.map(({ from_account, ...m }) => ({ ...m, mine: from_account === me.account_id })) });
});

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const p = await requireProfile(me.account_id);
  const { s, o, other } = await party((await ctx.params).id, me.account_id);
  const b = await req.json().catch(() => ({}));
  const r = redact(str(b.text, 2000, "Message"));
  await s`insert into connect_messages (offer_id, from_account, body, hidden) values (${o.id}, ${me.account_id}, ${r.text}, ${r.hidden})`;
  await textHost(other, `new message from ${p.display_name} about ${o.ref}.`);
  return json({ hidden: r.hidden }, 201);
});
