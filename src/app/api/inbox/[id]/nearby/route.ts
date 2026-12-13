import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { aiConfigured } from "@/lib/ai";
import { inboxDb, requireInbox } from "@/lib/inbox";
import { localGuide } from "@/lib/local-guide";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/**
 * Called when a conversation opens: makes sure the home's nearby-places guide exists, researching it in the
 * background if it's missing or out of date, so AI drafts and "Make it sound better" can name real places.
 */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
  if (!aiConfigured()) return json({ ready: false });
  const t = await inboxDb(me.account_id);
  const [th] = await t<{ property_id: string | null }[]>`select property_id::text from inbox_threads where id = ${id}`;
  if (!th?.property_id) return json({ ready: false });
  const s = await db();
  const [own] = await s`select 1 from properties where id = ${th.property_id} and account_id = ${me.account_id}`;
  if (!own) return json({ ready: false });
  const have = await localGuide(th.property_id);
  after(() => localGuide(th.property_id, true).catch((e) => console.error("nearby research failed", e)));
  return json({ ready: !!have });
});
