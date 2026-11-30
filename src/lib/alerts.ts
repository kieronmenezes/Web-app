import { db } from "./db";

/**
 * Text messages and automated phone calls through Twilio.
 * Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER.
 * Without them, alerts are skipped and recorded as "skipped".
 */

const twilioReady = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);

async function twilio(path: "Messages" | "Calls", params: Record<string, string>) {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/${path}.json`, {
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

export function portalUrl(path = "/staff") {
  const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "")).replace(/\/$/, "");
  return base + path;
}

type Recipient = { id: string; name: string; phone: string };

async function record(issueId: string, techId: string | null, channel: "sms" | "call", status: string, detail?: string) {
  const s = await db();
  await s`insert into alerts (issue_id, tech_id, channel, status, detail) values (${issueId}, ${techId}, ${channel}, ${status}, ${detail ?? null})`;
}

async function send(issueId: string, people: Recipient[], sms: string | null, speech: string | null) {
  for (const p of people) {
    for (const [channel, content] of [["sms", sms], ["call", speech]] as const) {
      if (!content) continue;
      if (!twilioReady()) { await record(issueId, p.id, channel, "skipped", "Twilio is not set up"); continue; }
      try {
        if (channel === "sms") await twilio("Messages", { To: p.phone, Body: content });
        else await twilio("Calls", { To: p.phone, Twiml: `<Response><Say voice="Polly.Amy">${xml(content)}</Say><Pause length="1"/><Say voice="Polly.Amy">${xml(content)}</Say></Response>` });
        await record(issueId, p.id, channel, "sent");
      } catch (e) {
        console.error("alert failed", e);
        await record(issueId, p.id, channel, "failed", String((e as Error).message).slice(0, 500));
      }
    }
  }
}

/** The host's team members who get alerts, and whether that host gets phone calls (TrustiHost's own account) or texts only. */
async function alertTeam(accountId: string) {
  const s = await db();
  const people = await s<Recipient[]>`select id, name, phone from technicians where account_id = ${accountId} and active and receive_alerts and phone <> ''`;
  const [a] = await s<{ alert_calls: boolean }[]>`select alert_calls from accounts where id = ${accountId}`;
  return { people, calls: !!a?.alert_calls };
}

const severityWord = (sev: string) => (sev === "emergency" ? "EMERGENCY" : sev === "urgent" ? "Urgent" : "New");

/** Every new guest report: text and call the whole team. */
export async function alertNewReport(i: { id: string; ref: number; property: string; title: string; severity: string; category: string; accountId: string }) {
  const url = portalUrl(`/staff?issue=${i.id}`);
  const sms = `TrustiHost ${severityWord(i.severity)} report MX-${i.ref} at ${i.property}: ${i.title}. Check the TrustiHost Maintenance Portal: ${url}`;
  const speech = `Hello, this is the TrustiHost maintenance bot. ${i.severity === "emergency" ? "This is an emergency. " : ""}A guest at ${i.property} has reported a ${i.category} issue: ${i.title}. You need to check the TrustiHost Maintenance Portal.`;
  const team = await alertTeam(i.accountId);
  await send(i.id, team.people, sms, team.calls ? speech : null);
}

/** The assistant could not fix it: text the whole team. */
export async function alertEscalated(i: { id: string; ref: number; property: string; title: string; entry: string | null; availability: string | null; accountId: string }) {
  const sms = `TrustiHost: MX-${i.ref} at ${i.property} needs a technician (the assistant couldn't fix it). ${i.title}.${i.entry ? " Entry: " + i.entry + "." : ""}${i.availability ? " Guest availability: " + i.availability + "." : ""} ${portalUrl(`/staff?issue=${i.id}`)}`;
  await send(i.id, (await alertTeam(i.accountId)).people, sms, null);
}

/** A job was assigned to someone: text and call that person. */
export async function alertAssigned(i: { id: string; ref: number; property: string; title: string; accountId: string }, tech: Recipient) {
  if (!tech.phone) return;
  const sms = `TrustiHost: you've been assigned MX-${i.ref} at ${i.property}: ${i.title}. ${portalUrl(`/staff?issue=${i.id}`)}`;
  const speech = `Hello ${tech.name}, this is the TrustiHost maintenance bot. You have been assigned a job at ${i.property}: ${i.title}. Please check the TrustiHost Maintenance Portal.`;
  const { calls } = await alertTeam(i.accountId);
  await send(i.id, [tech], sms, calls ? speech : null);
}
