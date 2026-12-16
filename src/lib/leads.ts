import { db } from "./db";
import { bad } from "./http";

/**
 * Owner Portal → Leads. Businesses TrustiHost wants to win: found by the lead-gen agents (.claude/agents),
 * added by hand, imported from the agents' leads.csv, or created from a website demo request.
 * The rules behind the fields (scoring, legal form, who may be emailed) are in docs/sales/playbook.md.
 */

export const STATUSES = ["new", "qualified", "drafted", "approved", "contacted", "replied", "demo", "trial", "won", "lost", "do_not_contact"] as const;
export type LeadStatus = (typeof STATUSES)[number];
export const LEGAL_FORMS = ["ltd", "llp", "plc", "sole_trader", "partnership", "unknown"] as const;
/** Legal forms we may email without prior consent (PECR "corporate subscribers"). */
export const CORPORATE = ["ltd", "llp", "plc"];
export const CONFIDENCE = ["confirmed", "likely", "unknown"] as const;
export const SOURCES = ["Samuel Leeds community", "Samuel Leeds event", "Web search", "Competitor directory", "Companies House", "LinkedIn", "Referral", "Partner", "Website demo request", "Other"];
export const DRAFT_KINDS = ["email1", "email2", "email3", "linkedin", "call", "post"] as const;

export type Lead = {
  id: string; segment: string; source: string; business_name: string; company_number: string; legal_form: string; website: string; domain: string; town: string;
  listings: number | null; competitor: string; competitor_confidence: string; competitor_evidence: string; contact_name: string; contact_role: string;
  contact_email: string; contact_phone: string; contact_source: string; linkedin: string; score: number | null; tier: string; pains: string; status: LeadStatus;
  next_step: string; follow_up_on: string | null; owner_name: string; notes: string; last_contacted_at: string | null; demo_request_id: string | null;
  created_at: string; updated_at: string; drafts?: number; drafts_ready?: number;
};
export type LeadDraft = { id: string; lead_id: string; kind: string; subject: string; body: string; compliance: string; sent_at: string | null; created_at: string };
export type LeadEvent = { id: string; lead_id: string; kind: string; text: string; by_name: string; created_at: string };

const TEXT: Record<string, number> = {
  source: 80, business_name: 160, company_number: 20, website: 300, town: 80, competitor: 60, competitor_evidence: 2000, contact_name: 120, contact_role: 120,
  contact_email: 200, contact_phone: 40, contact_source: 500, linkedin: 300, pains: 2000, next_step: 200, owner_name: 80, notes: 5000,
};

/** "https://www.Example.co.uk/about" → "example.co.uk" (how duplicates are spotted). */
export function domainOf(url: string) {
  const s = url.trim().toLowerCase();
  if (!s) return "";
  try { return new URL(/^https?:\/\//.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, ""); } catch { return ""; }
}

const pick = <T extends readonly string[]>(v: unknown, list: T, fallback: T[number]): T[number] => {
  const s = typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  return (list as readonly string[]).includes(s) ? (s as T[number]) : fallback;
};
const int = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[^\d.-]/g, "")) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : null;
};
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null);

/** Cleans what the browser, an agent or a CSV row sends. Only fields present in the input are returned (for partial updates). */
export function cleanLead(input: Record<string, unknown>, partial = false) {
  const out: Record<string, string | number | null> = {};
  for (const [k, max] of Object.entries(TEXT)) {
    if (!(k in input)) continue;
    const v = input[k];
    out[k] = (typeof v === "string" ? v : v == null ? "" : String(v)).trim().slice(0, max);
  }
  if ("contact_email" in out) out.contact_email = String(out.contact_email).toLowerCase();
  if (out.contact_email && !/^\S+@\S+\.\S+$/.test(String(out.contact_email))) bad(`"${out.contact_email}" isn't an email address.`);
  if ("website" in out) out.domain = domainOf(String(out.website));
  if ("segment" in input) out.segment = String(input.segment).trim().toUpperCase().startsWith("B") ? "B" : "A";
  if ("legal_form" in input) out.legal_form = pick(input.legal_form, LEGAL_FORMS, "unknown");
  if ("competitor_confidence" in input) out.competitor_confidence = pick(input.competitor_confidence, CONFIDENCE, "unknown");
  if ("status" in input) out.status = pick(input.status, STATUSES, "new");
  if ("listings" in input || "listings_estimate" in input) out.listings = int(input.listings ?? input.listings_estimate, 0, 100000);
  if ("score" in input) out.score = int(input.score, 0, 100);
  if ("tier" in input) { const t = String(input.tier ?? "").trim().toUpperCase(); out.tier = ["A", "B", "C"].includes(t) ? t : ""; }
  if ("follow_up_on" in input) out.follow_up_on = date(input.follow_up_on);
  if (!partial && !out.business_name) bad("Business name is required.");
  if ("business_name" in out && !out.business_name) bad("Business name is required.");
  return out;
}

function cleanDraft(d: Record<string, unknown>) {
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const body = s(d.body, 20000);
  if (!body) return null;
  return { kind: pick(d.kind, DRAFT_KINDS, "email1"), subject: s(d.subject, 300), body, compliance: s(d.compliance, 500) };
}

export async function listLeads(): Promise<Lead[]> {
  const s = await db();
  return s<Lead[]>`
    select l.*, to_char(l.follow_up_on, 'YYYY-MM-DD') as follow_up_on,
      (select count(*)::int from lead_drafts d where d.lead_id = l.id) as drafts,
      (select count(*)::int from lead_drafts d where d.lead_id = l.id and d.sent_at is null and d.compliance ilike 'pass%') as drafts_ready
    from leads l order by l.updated_at desc limit 5000`;
}

export async function getLead(id: string) {
  const s = await db();
  const [lead] = await s<Lead[]>`select *, to_char(follow_up_on, 'YYYY-MM-DD') as follow_up_on from leads where id = ${id}`;
  if (!lead) bad("That lead no longer exists.", 404);
  const drafts = await s<LeadDraft[]>`select * from lead_drafts where lead_id = ${id} order by kind, created_at`;
  const events = await s<LeadEvent[]>`select * from lead_events where lead_id = ${id} order by created_at desc limit 200`;
  return { lead, drafts, events };
}

export async function addEvent(leadId: string, kind: string, text: string, by: string) {
  const s = await db();
  await s`insert into lead_events (lead_id, kind, text, by_name) values (${leadId}, ${kind}, ${text.slice(0, 5000)}, ${by})`;
}

/**
 * Adds leads, merging into an existing lead with the same website domain (blank fields are filled, nothing is overwritten
 * except score, tier and status moving forward). Never touches a do-not-contact lead.
 */
export async function importLeads(rows: Record<string, unknown>[], by: string) {
  const s = await db();
  const res = { added: 0, updated: 0, skipped: [] as string[], ids: [] as string[] };
  for (const raw of rows.slice(0, 2000)) {
    let lead: ReturnType<typeof cleanLead>;
    try { lead = cleanLead(raw); } catch (e) { res.skipped.push(`${String(raw.business_name || "?")}: ${(e as Error).message}`); continue; }
    const drafts = (Array.isArray(raw.drafts) ? raw.drafts : []).map((d) => cleanDraft(d as Record<string, unknown>)).filter((d): d is NonNullable<typeof d> => !!d);
    const [found] = lead.domain
      ? await s<Lead[]>`select * from leads where domain = ${lead.domain}`
      : await s<Lead[]>`select * from leads where lower(business_name) = lower(${String(lead.business_name)}) and domain = ''`;
    let id: string;
    if (found) {
      if (found.status === "do_not_contact") { res.skipped.push(`${found.business_name}: marked do not contact`); continue; }
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(lead)) {
        const cur = (found as unknown as Record<string, unknown>)[k];
        if (v === null || v === "" || k === "status") continue;
        if (cur === null || cur === "" || cur === "unknown" || k === "score" || k === "tier") patch[k] = v;
      }
      if (lead.status && STATUSES.indexOf(lead.status as LeadStatus) > STATUSES.indexOf(found.status) && lead.status !== "do_not_contact") patch.status = lead.status;
      if (Object.keys(patch).length) await s`update leads set ${s(patch as Record<string, string>)}, updated_at = now() where id = ${found.id}`;
      id = found.id;
      res.updated++;
      if (Object.keys(patch).length) await addEvent(id, "import", `Updated from import: ${Object.keys(patch).join(", ")}`, by);
    } else {
      const [row] = await s<{ id: string }[]>`insert into leads ${s(lead as Record<string, string>)} returning id`;
      id = row.id;
      res.added++;
      await addEvent(id, "import", `Added${lead.source ? ` (${lead.source})` : ""}`, by);
    }
    res.ids.push(id);
    for (const d of drafts) {
      const [dup] = await s`select 1 from lead_drafts where lead_id = ${id} and kind = ${d.kind} and body = ${d.body}`;
      if (!dup) await s`insert into lead_drafts ${s({ ...d, lead_id: id })}`;
    }
  }
  return res;
}

export async function createLead(input: Record<string, unknown>, by: string) {
  const r = await importLeads([input], by);
  if (r.skipped.length) bad(r.skipped[0]);
  if (!r.added) bad("A lead with that website is already in the list.", 409);
  return r.ids[0];
}

/** Changes a lead. Status changes and do-not-contact are logged on its timeline. */
export async function updateLead(id: string, input: Record<string, unknown>, by: string) {
  const s = await db();
  const { lead: before } = await getLead(id);
  const patch = cleanLead(input, true);
  if (patch.domain) {
    const [other] = await s`select business_name from leads where domain = ${patch.domain} and id <> ${id}`;
    if (other) bad(`${other.business_name} already uses that website.`, 409);
  }
  if (patch.status === "do_not_contact") {
    // Keep only what's needed to never contact them again.
    Object.assign(patch, { contact_name: "", contact_role: "", contact_email: "", contact_phone: "", linkedin: "", follow_up_on: null, next_step: "Never contact" });
    await s`delete from lead_drafts where lead_id = ${id} and sent_at is null`;
  }
  if (!Object.keys(patch).length) return;
  await s`update leads set ${s(patch as Record<string, string>)}, updated_at = now() where id = ${id}`;
  if (patch.status && patch.status !== before.status) await addEvent(id, "status", `${label(before.status)} → ${label(patch.status as string)}`, by);
}

export async function markDraftSent(leadId: string, draftId: string, by: string) {
  const s = await db();
  const { lead } = await getLead(leadId);
  if (lead.status === "do_not_contact") bad("This business asked not to be contacted.");
  const [d] = await s<LeadDraft[]>`update lead_drafts set sent_at = now() where id = ${draftId} and lead_id = ${leadId} and sent_at is null returning *`;
  if (!d) bad("That draft was already marked as sent.");
  const ahead = STATUSES.indexOf(lead.status) < STATUSES.indexOf("contacted");
  const follow = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  await s`update leads set last_contacted_at = now(), status = ${ahead ? "contacted" : lead.status}, follow_up_on = ${follow}, updated_at = now() where id = ${leadId}`;
  await addEvent(leadId, "sent", `Sent ${KIND_LABEL[d.kind] ?? d.kind}${d.subject ? `: “${d.subject}”` : ""}`, by);
  if (ahead) await addEvent(leadId, "status", `${label(lead.status)} → Contacted`, by);
}

export async function deleteLead(id: string) {
  const s = await db();
  await s`delete from leads where id = ${id}`;
}

/** A website demo request becomes a lead at the Demo stage (or updates the lead it matches). */
export async function leadFromDemo(d: { id: string; name: string; email: string; phone: string; company: string; listings: number | null; heardFrom: string; message: string }) {
  try {
    const s = await db();
    const domain = /@(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|aol|btinternet|sky|proton(mail)?)\./i.test(d.email) ? "" : d.email.split("@")[1] ?? "";
    const [found] = domain ? await s<Lead[]>`select * from leads where domain = ${domain}` : await s<Lead[]>`select * from leads where contact_email = ${d.email}`;
    const note = `Asked for a demo on the website${d.heardFrom ? ` (heard about us from: ${d.heardFrom})` : ""}${d.message ? `: “${d.message}”` : ""}`;
    if (found) {
      await s`update leads set status = case when status in ('won','trial','do_not_contact') then status else 'demo' end, demo_request_id = ${d.id},
        contact_email = case when contact_email = '' then ${d.email} else contact_email end, contact_phone = case when contact_phone = '' then ${d.phone} else contact_phone end,
        updated_at = now() where id = ${found.id}`;
      await addEvent(found.id, "status", note, "Website");
      return;
    }
    const source = /samuel|leeds/i.test(d.heardFrom) ? (/event/i.test(d.heardFrom) ? "Samuel Leeds event" : "Samuel Leeds community") : "Website demo request";
    const [row] = await s<{ id: string }[]>`insert into leads ${s({
      segment: (d.listings ?? 0) >= 10 ? "A" : "B", source, business_name: d.company || d.name, contact_name: d.name, contact_email: d.email, contact_phone: d.phone,
      contact_source: "They asked for a demo on trustihost.com", listings: d.listings, status: "demo", domain, website: domain, demo_request_id: d.id,
      next_step: "Book and run the demo", follow_up_on: new Date().toISOString().slice(0, 10),
    } as unknown as Record<string, string>)} returning id`;
    await addEvent(row.id, "import", note, "Website");
  } catch (e) { console.error("lead from demo request", e); } // never lose the demo request over this
}

export const KIND_LABEL: Record<string, string> = { email1: "Email 1", email2: "Email 2", email3: "Email 3", linkedin: "LinkedIn note", call: "Call script", post: "Community post" };
export const STATUS_LABEL: Record<string, string> = {
  new: "New", qualified: "Qualified", drafted: "Drafted", approved: "Ready to send", contacted: "Contacted", replied: "Replied", demo: "Demo", trial: "On trial",
  won: "Won", lost: "Lost", do_not_contact: "Do not contact",
};
const label = (s: string) => STATUS_LABEL[s] ?? s;
