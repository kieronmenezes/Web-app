import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { tenantDb } from "./tenant";
import { siteOrigin } from "./domains";
import { twilio, twilioReady } from "./alerts";
import { translate } from "./ai";

/**
 * Two-way texting with guests, so they can close the page and still talk to the team.
 * - When a guest reports with a mobile number, they get a text with the private link to their report.
 * - Replies from the team, the assistant and progress updates are texted to them while they're away from the page.
 * - They can reply by text: Twilio sends it to /api/sms/inbound and it lands in the same chat.
 * Uses the same Twilio number as the team alerts.
 */

/** A UK-style or international number as +447700900123, or null if it doesn't look like a mobile number. */
export function e164(raw: string | null | undefined): string | null {
  let n = (raw || "").replace(/[\s().-]/g, "");
  if (n.startsWith("00")) n = "+" + n.slice(2);
  else if (/^0\d{10}$/.test(n)) n = "+44" + n.slice(1);
  else if (/^44\d{10}$/.test(n)) n = "+" + n;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
}

/** Remembers the guest's number for this report, so their text replies reach it. */
export async function registerGuestThread(issueId: string, accountId: string, phoneRaw: string) {
  const phone = e164(phoneRaw);
  if (!phone) return null;
  const s = await db();
  await s`insert into guest_threads (issue_id, account_id, phone) values (${issueId}, ${accountId}, ${phone})
    on conflict (issue_id) do update set phone = excluded.phone, created_at = now()`;
  return phone;
}

async function sms(to: string, body: string) {
  if (!twilioReady()) return;
  try { await twilio("Messages", { To: to, Body: body.slice(0, 1200) }); }
  catch (e) { console.error("guest text failed", e); }
}

async function hostName(accountId: string) {
  const s = await db();
  const [a] = await s<{ name: string; subdomain: string | null }[]>`select name, subdomain from accounts where id = ${accountId}`;
  return { name: a?.name || "TrustiHost", subdomain: a?.subdomain ?? null };
}

/** The first text, with the private link (only known at the moment the report is made). */
export async function textReportLink(i: { id: string; ref: number; token: string; property: string; phone: string; lang: string; accountId: string }) {
  const to = e164(i.phone);
  if (!to) return;
  const host = await hostName(i.accountId);
  const link = `${siteOrigin(host.subdomain)}/i/${i.id}#t=${i.token}`;
  let msg = `We've got your report about ${i.property}. You can close the page: we'll text you updates, and you can reply to this text to message the team.`;
  if (i.lang !== "en") msg = (await translate(msg, i.lang, "en").catch(() => null)) ?? msg;
  await sms(to, `${host.name}: ${msg}\n\n${link}`);
}

/** Texts a new message to the guest, unless they have the report open right now. */
export async function textGuestIfAway(issue: { id: string; account_id: string; guest_phone: string }, text: string) {
  const to = e164(issue.guest_phone);
  if (!to || !twilioReady() || !text.trim()) return;
  const t = await tenantDb(issue.account_id);
  const [r] = await t<{ away: boolean }[]>`select (case when guest_seen_at is null then created_at < now() - interval '2 minutes' else guest_seen_at < now() - interval '90 seconds' end) as away from issues where id = ${issue.id}`;
  if (!r?.away) return;
  const host = await hostName(issue.account_id);
  await sms(to, `${host.name}: ${text.trim()}\n\n(Reply to this text to answer.)`);
}

/** Checks Twilio's signature on an incoming webhook (see Twilio's "Webhooks security"). */
export function twilioSignatureOk(url: string, params: URLSearchParams, signature: string | null) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token || !signature) return false;
  const data = url + [...params.keys()].sort().map((k) => k + params.getAll(k).join("")).join("");
  const want = createHmac("sha1", token).update(data).digest();
  const got = Buffer.from(signature, "base64");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The report a guest's text belongs to: the latest one made with that number in the last 60 days. */
export async function threadForPhone(phoneRaw: string) {
  const phone = e164(phoneRaw);
  if (!phone) return null;
  const s = await db();
  const [r] = await s<{ issue_id: string; account_id: string }[]>`
    select issue_id, account_id from guest_threads where phone = ${phone} and created_at > now() - interval '60 days' order by created_at desc limit 1`;
  return r ?? null;
}
