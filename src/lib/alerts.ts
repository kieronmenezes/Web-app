import { db } from "./db";
import { tenantDb } from "./tenant";
import { siteOrigin } from "./domains";

/**
 * Text messages and automated phone calls through Twilio.
 * Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER.
 * Without them, alerts are skipped and recorded as "skipped".
 */

export const twilioReady = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);

export async function twilio(path: "Messages" | "Calls", params: Record<string, string>) {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const res = await fetch(`${process.env.TWILIO_API_BASE || "https://api.twilio.com"}/2010-04-01/Accounts/${sid}/${path}.json`, { // TWILIO_API_BASE is for tests only
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ From: process.env.TWILIO_FROM_NUMBER!, ...params }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Twilio ${path} ${res.status}: ${body.slice(0, 300)}`);
  }
}

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

export function portalUrl(path = "/staff", subdomain: string | null = null) {
  return siteOrigin(subdomain) + path;
}

type Recipient = { id: string; name: string; phone: string };
/** Stands in for the recipient's login id in a text's job link. */
const AS = "__as__";
const jobPath = (id: string) => `/staff?issue=${id}&as=${AS}`;

async function record(accountId: string, issueId: string, techId: string | null, channel: "sms" | "call", status: string, detail?: string) {
  const s = await tenantDb(accountId);
  await s`insert into alerts (issue_id, tech_id, channel, status, detail) values (${issueId}, ${techId}, ${channel}, ${status}, ${detail ?? null})`;
}

async function send(accountId: string, issueId: string, people: Recipient[], sms: string | null, speech: string | null) {
  for (const p of people) {
    for (const [channel, content] of [["sms", sms], ["call", speech]] as const) {
      if (!content) continue;
      if (!twilioReady()) { await record(accountId, issueId, p.id, channel, "skipped", "Twilio is not set up"); continue; }
      try {
        // Job links carry ?as=<this person's login>, so someone who works for several hosts lands on the right one.
        if (channel === "sms") await twilio("Messages", { To: p.phone, Body: content.replaceAll(AS, p.id) });
        else await twilio("Calls", { To: p.phone, Twiml: `<Response><Say voice="Polly.Amy">${xml(content)}</Say><Pause length="1"/><Say voice="Polly.Amy">${xml(content)}</Say></Response>` });
        await record(accountId, issueId, p.id, channel, "sent");
      } catch (e) {
        console.error("alert failed", e);
        await record(accountId, issueId, p.id, channel, "failed", String((e as Error).message).slice(0, 500));
      }
    }
  }
}

/** The host's team members who get alerts, and whether that host gets phone calls (TrustiHost's own account) or texts only. */
async function alertTeam(accountId: string) {
  const s = await db();
  const people = await s<Recipient[]>`select id, name, phone from technicians where account_id = ${accountId} and active and receive_alerts and not cleaning_only and not own_jobs_only and phone <> ''`;
  const [a] = await s<{ alert_calls: boolean; alert_mode: string; subdomain: string | null }[]>`select alert_calls, alert_mode, subdomain from accounts where id = ${accountId}`;
  return { people, calls: !!a?.alert_calls, newReports: a?.alert_mode !== "escalated", subdomain: a?.subdomain ?? null };
}

const severityWord = (sev: string) => (sev === "emergency" ? "EMERGENCY" : sev === "urgent" ? "Urgent" : "New");

/** Every new guest report: text and call the whole team. */
export async function alertNewReport(i: { id: string; ref: number; property: string; title: string; severity: string; category: string; accountId: string }) {
  const team = await alertTeam(i.accountId);
  if (!team.newReports && i.severity !== "emergency") return; // this host only wants alerts when the assistant hands over (emergencies always alert)
  const url = portalUrl(jobPath(i.id), team.subdomain);
  const sms = `TrustiHost ${severityWord(i.severity)} report MX-${i.ref} at ${i.property}: ${i.title}. Check the TrustiHost Maintenance Portal: ${url}`;
  const speech = `Hello, this is the TrustiHost maintenance bot. ${i.severity === "emergency" ? "This is an emergency. " : ""}A guest at ${i.property} has reported a ${i.category} issue: ${i.title}. You need to check the TrustiHost Maintenance Portal.`;
  await send(i.accountId, i.id, team.people, sms, team.calls ? speech : null);
}

/** The assistant could not fix it: text the whole team. */
export async function alertEscalated(i: { id: string; ref: number; property: string; title: string; entry: string | null; availability: string | null; accountId: string }) {
  const team = await alertTeam(i.accountId);
  const sms = `TrustiHost: MX-${i.ref} at ${i.property} needs a technician (the assistant couldn't fix it). ${i.title}.${i.entry ? " Entry: " + i.entry + "." : ""}${i.availability ? " Guest availability: " + i.availability + "." : ""} ${portalUrl(jobPath(i.id), team.subdomain)}`;
  await send(i.accountId, i.id, team.people, sms, null);
}

/** A job was assigned to someone: text and call that person. */
export async function alertAssigned(i: { id: string; ref: number; property: string; title: string; accountId: string }, tech: Recipient) {
  if (!tech.phone) return;
  const team = await alertTeam(i.accountId);
  const sms = `TrustiHost: you've been assigned MX-${i.ref} at ${i.property}: ${i.title}. ${portalUrl(jobPath(i.id), team.subdomain)}`;
  const speech = `Hello ${tech.name}, this is the TrustiHost maintenance bot. You have been assigned a job at ${i.property}: ${i.title}. Please check the TrustiHost Maintenance Portal.`;
  await send(i.accountId, i.id, [tech], sms, team.calls ? speech : null);
}

/** A demo was requested on the website: text the TrustiHost account's team members who get alerts. */
export async function alertDemoRequest(d: { name: string; company: string; phone: string; email: string; listings: number | null; bestTime: string }) {
  if (!twilioReady()) return;
  const s = await db();
  const people = await s<Recipient[]>`select t.id, t.name, t.phone from technicians t join accounts a on a.id = t.account_id
    where a.is_owner and t.active and t.receive_alerts and t.is_admin and t.phone <> ''`;
  const body = `TrustiHost: demo request from ${d.name}${d.company ? ` (${d.company})` : ""}${d.listings ? `, ${d.listings} listings` : ""}. ${d.phone || d.email}${d.bestTime ? `. Best time: ${d.bestTime}` : ""}. Details: ${portalUrl("/owner")}`;
  for (const p of people) {
    try { await twilio("Messages", { To: p.phone, Body: body.slice(0, 600) }); } catch (e) { console.error("demo alert failed", e); }
  }
}
