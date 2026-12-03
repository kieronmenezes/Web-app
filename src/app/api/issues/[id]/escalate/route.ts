import { after } from "next/server";
import { handle, json, bad, str } from "@/lib/http";
import { addMessage, guestIssue, guestToken, issueDb } from "@/lib/issues";
import { alertEscalated } from "@/lib/alerts";
import { e164, registerGuestThread, textReportLink } from "@/lib/guest-sms";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ENTRY: Record<string, string> = {
  yes: "Yes, they can come in if I'm out",
  call: "Call or message me first",
  present: "Only when I'm there",
};

/** Guest asks for a technician, saying whether they can enter and when suits. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const issue = await guestIssue(id, guestToken(req));
  if (issue.status !== "troubleshooting") bad("This report is already with the maintenance team.", 409);
  const body = await req.json().catch(() => ({}));
  const entry = ENTRY[String(body.entry)] ?? bad("Choose whether a technician can come in.");
  const availability = str(body.availability, 300, "When suits you");
  const phone = str(body.phone, 30, "Phone number", false);
  const s = await issueDb(issue);
  await s`update issues set status = 'escalated', escalated_at = now(), entry_permission = ${entry}, availability = ${availability},
    guest_phone = case when ${phone} <> '' then ${phone} else guest_phone end, updated_at = now() where id = ${id}`;
  await addMessage(issue, "system", "Sent to the maintenance team. A technician will reply here.");
  if (phone && e164(phone) && e164(phone) !== e164(issue.guest_phone)) {
    // A new number: from now on, updates are texted and they can reply by text.
    const token = guestToken(req)!;
    after(async () => {
      await registerGuestThread(id, issue.account_id, phone);
      await textReportLink({ id, ref: issue.ref, token, property: issue.property_name, phone, lang: issue.guest_lang, accountId: issue.account_id }).catch((e) => console.error(e));
    });
  }
  after(() => alertEscalated({ id, ref: issue.ref, property: issue.property_name, title: issue.title, entry, availability, accountId: issue.account_id }));
  return json({ ok: true });
});
