import { after } from "next/server";
import { addMessage, loadIssue, issueDb } from "@/lib/issues";
import { alertEscalated } from "@/lib/alerts";
import { threadForPhone, twilioSignatureOk } from "@/lib/guest-sms";
import { mainOrigin } from "@/lib/domains";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const twiml = (reply?: string) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${reply ? `<Message>${xml(reply)}</Message>` : ""}</Response>`, { headers: { "Content-Type": "text/xml" } });

/**
 * A guest replies by text. Set this as the "A message comes in" webhook (HTTP POST) on the Twilio number:
 *   https://<your domain>/api/sms/inbound
 * The text is added to the guest's latest report as if they'd typed it in the chat.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const params = new URLSearchParams(raw);
  const u = new URL(req.url);
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || u.host).split(",")[0].trim();
  const proto = (req.headers.get("x-forwarded-proto") || u.protocol.replace(":", "")).split(",")[0].trim();
  if (!twilioSignatureOk(`${proto}://${host}${u.pathname}${u.search}`, params, req.headers.get("x-twilio-signature"))) {
    return new Response("Forbidden", { status: 403 });
  }

  const text = (params.get("Body") || "").trim().slice(0, 2000);
  const thread = await threadForPhone(params.get("From") || "");
  if (!thread) return twiml(`Sorry, we couldn't match this number to a report. To report a problem, go to ${mainOrigin() || "our website"}/report`);
  if (!text) return twiml();

  const issue = await loadIssue(thread.issue_id, thread.account_id);
  if (!issue) return twiml();
  await addMessage(issue, "guest", text);
  if (issue.status === "troubleshooting") {
    // They've left the page, so they can't tap "get a technician": hand it to the team now.
    const t = await issueDb(issue);
    await t`update issues set status = 'escalated', escalated_at = now(), ai_pending = false, updated_at = now() where id = ${issue.id} and status = 'troubleshooting'`;
    await addMessage(issue, "system", "Sent to the maintenance team. A technician will reply on your report page.");
    after(() => alertEscalated({ id: issue.id, ref: issue.ref, property: issue.property_name, title: issue.title, entry: null, availability: null, accountId: issue.account_id }));
  }
  if (issue.status === "fixed" || issue.status === "resolved") return twiml("Thanks, we've passed your message on. This report was marked as fixed, so if the problem is back, tap \"It's broken again\" on your report page.");
  return twiml();
}
