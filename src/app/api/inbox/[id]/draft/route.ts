import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { decideDraft, draftsOn, makeDraft, requireInbox } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/**
 * The host's decision on an AI reply draft. Nothing reaches the guest until the host approves it here.
 *   { action: "send", draftId, text?, translateTo? }  sends it (as edited, if text is given)
 *   { action: "discard", draftId }                     throws it away
 *   { action: "write" }                                writes a draft now (the host tapped "✨ AI reply")
 *   { action: "again" }                                writes a fresh draft
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Conversation not found.", 404);
  const b = await req.json().catch(() => ({}));
  if (b.action === "write") {
    if (!(await draftsOn(me.account_id))) bad("AI replies need TrustiHost AI, which isn't switched on.", 503);
    const made = (await makeDraft(me.account_id, id)) ?? (await makeDraft(me.account_id, id, true));
    if (!made) bad("There's no new guest message to reply to.", 400);
    return json({ ok: true });
  }
  if (b.action === "again") { after(() => makeDraft(me.account_id, id, true).catch((e) => console.error("AI draft failed", e))); return json({ ok: true }); }
  if (b.action !== "send" && b.action !== "discard") bad("Unknown action.");
  if (typeof b.draftId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.draftId)) bad("Draft not found.", 404);
  const text = typeof b.text === "string" ? b.text.slice(0, 5000) : undefined;
  const translateTo = typeof b.translateTo === "string" ? b.translateTo.slice(0, 40) : null;
  const sent = await decideDraft(me.account_id, id, b.draftId, b.action, me.name || "Team", text, translateTo);
  return json({ ok: true, sent });
});
