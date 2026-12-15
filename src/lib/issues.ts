import { db } from "./db";
import { e164, textGuestIfAway } from "./guest-sms";
import { twilioReady } from "./alerts";
import { photoUrl, sameHash, sha256, HttpError } from "./auth";
import { assistantReply, aiConfigured, translate, ESCALATE_MARK } from "./ai";
import { guestAiIncluded } from "./plans";
import { videosOf, videoUrl } from "./videos";
import { tenantDb, accountOfIssue } from "./tenant";
import { assistantKnowledge } from "./property-profile-server";

export const STATUSES = ["troubleshooting", "escalated", "assigned", "on_the_way", "fixed", "resolved"] as const;
export type Status = (typeof STATUSES)[number];
export const OPEN: Status[] = ["troubleshooting", "escalated", "assigned", "on_the_way"];

/** A report from the host's own database, plus property and technician details from the shared directory. */
export type IssueRow = {
  id: string; ref: number; property_id: string; account_id: string; property_name: string; property_city: string; property_notes: string;
  guest_name: string; guest_phone: string; guest_lang: string; guest_token_hash: string;
  category: string; title: string; description: string; description_en: string | null;
  severity: string; status: Status; ai_pending: boolean; entry_permission: string | null; availability: string | null;
  assigned_tech_id: string | null; assigned_name: string | null;
  fix_note: string | null; fix_parts: string | null; fix_cost: string | null; rating: number | null; rating_comment: string | null;
  created_at: Date; updated_at: Date; escalated_at: Date | null; assigned_at: Date | null; closed_at: Date | null;
};

/** The database for an issue's account. */
export const issueDb = (issue: { account_id: string }) => tenantDb(issue.account_id);

/** Names of team members by id (kept in the shared directory). */
export async function techNames(ids: (string | null)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map<string, string>();
  const s = await db();
  const rows = await s<{ id: string; name: string }[]>`select id, name from technicians where id = any(${list})`;
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function loadIssue(id: string, accountId: string): Promise<IssueRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const t = await tenantDb(accountId);
  const [i] = await t<Omit<IssueRow, "account_id" | "property_name" | "property_city" | "property_notes" | "assigned_name">[]>`select * from issues where id = ${id}`;
  if (!i) return null;
  const s = await db();
  const [p] = await s<{ name: string; city: string; notes: string; account_id: string }[]>`select name, city, notes, account_id from properties where id = ${i.property_id}`;
  if (!p || p.account_id !== accountId) return null; // a report always belongs to a property of the same account
  const names = await techNames([i.assigned_tech_id]);
  return { ...i, account_id: accountId, property_name: p.name, property_city: p.city, property_notes: p.notes, assigned_name: i.assigned_tech_id ? names.get(i.assigned_tech_id) ?? null : null };
}

/** Loads a job for a team member of the same host account, or throws 404. */
export async function staffIssue(id: string, me: { account_id: string; id?: string; own_jobs_only?: boolean }): Promise<IssueRow> {
  const issue = await loadIssue(id, me.account_id);
  if (!issue) throw new HttpError(404, "That job doesn't exist.");
  // Someone who only sees the jobs given to them can't open anyone else's.
  if (me.own_jobs_only && issue.assigned_tech_id !== me.id) throw new HttpError(404, "That job doesn't exist.");
  return issue;
}

/** Loads an issue for a guest holding its access token, or throws 404. */
export async function guestIssue(id: string, token: string | null): Promise<IssueRow> {
  const accountId = await accountOfIssue(id);
  const issue = accountId ? await loadIssue(id, accountId) : null;
  if (!issue || !token || !sameHash(sha256(token), issue.guest_token_hash)) throw new HttpError(404, "We couldn't find that report. Use the link you were given when you reported it.");
  return issue;
}

export const guestToken = (req: Request) => req.headers.get("x-guest-token");

type MsgRow = { id: string; role: string; tech_id: string | null; tech_name: string | null; body: string; body_en: string | null; body_guest: string | null; created_at: Date };
type PhotoRow = { id: string; kind: string; created_at: Date };

async function messagesOf(issue: IssueRow): Promise<MsgRow[]> {
  const t = await issueDb(issue);
  const rows = await t<Omit<MsgRow, "tech_name">[]>`
    select id, role, tech_id, body, body_en, body_guest, created_at from messages where issue_id = ${issue.id} order by created_at, id`;
  const names = await techNames(rows.map((r) => r.tech_id));
  return rows.map((r) => ({ ...r, tech_name: r.tech_id ? names.get(r.tech_id) ?? null : null }));
}
async function photosOf(issue: IssueRow) {
  const t = await issueDb(issue);
  return t<PhotoRow[]>`select id, kind, created_at from photos where issue_id = ${issue.id} order by created_at, id`;
}
const firstName = (n: string | null) => (n || "").split(/\s+/)[0] || "Technician";
const stripMark = (t: string) => t.replace(new RegExp("\\s*" + ESCALATE_MARK.replace(/[[\]]/g, "\\$&") + "\\s*$"), "").trim();

function mediaOf(issue: IssueRow, photos: PhotoRow[], videos: Awaited<ReturnType<typeof videosOf>>) {
  const a = issue.account_id;
  return {
    photos: photos.filter((p) => p.kind !== "frame").map((p) => ({ id: p.id, kind: p.kind, url: photoUrl(p.id, a) })),
    videos: videos.map((v) => ({ id: v.id, kind: v.kind, url: videoUrl(v.id, a), poster: v.poster_photo_id ? photoUrl(v.poster_photo_id, a) : null, type: v.content_type })),
  };
}

/** What a guest sees. Messages are shown in the guest's language. */
export async function guestView(issue: IssueRow) {
  const [msgs, photos, videos] = await Promise.all([messagesOf(issue), photosOf(issue), videosOf(issue.id, issue.account_id)]);
  const lastAi = [...msgs].reverse().find((m) => m.role === "ai");
  const s = await db();
  const [acct] = await s<{ contact_phone: string | null; emergency_phone: string | null }[]>`select contact_phone, emergency_phone from accounts where id = ${issue.account_id}`;
  return {
    id: issue.id, ref: issue.ref, property: issue.property_name, category: issue.category, title: issue.title,
    description: issue.description, status: issue.status, severity: issue.severity, aiPending: issue.ai_pending,
    lang: issue.guest_lang, guestName: issue.guest_name,
    textUpdates: twilioReady() && !!e164(issue.guest_phone),
    entryPermission: issue.entry_permission, availability: issue.availability,
    technician: issue.assigned_name ? firstName(issue.assigned_name) : null,
    fixNote: issue.fix_note, rating: issue.rating, ratingComment: issue.rating_comment,
    aiSuggestsEscalation: !!lastAi && lastAi.body.trimEnd().endsWith(ESCALATE_MARK),
    createdAt: issue.created_at,
    contactPhone: acct?.contact_phone || null, emergencyPhone: acct?.emergency_phone || null,
    ...mediaOf(issue, photos, videos),
    messages: msgs.map((m) => ({
      id: m.id, role: m.role, at: m.created_at,
      who: m.role === "staff" ? firstName(m.tech_name) : null,
      text: stripMark(m.body_guest ?? m.body),
    })),
  };
}

/** What the maintenance team sees. Messages are shown in English with the original kept. */
export async function staffView(issue: IssueRow) {
  const [msgs, photos, videos] = await Promise.all([messagesOf(issue), photosOf(issue), videosOf(issue.id, issue.account_id)]);
  const t = await issueDb(issue);
  const alertRows = await t<{ channel: string; status: string; tech_id: string | null; created_at: Date }[]>`
    select channel, status, tech_id, created_at from alerts where issue_id = ${issue.id} order by created_at`;
  const names = await techNames(alertRows.map((a) => a.tech_id));
  const alerts = alertRows.map((a) => ({ channel: a.channel, status: a.status, tech_name: a.tech_id ? names.get(a.tech_id) ?? null : null, created_at: a.created_at }));
  return {
    id: issue.id, ref: issue.ref, propertyId: issue.property_id, property: issue.property_name, city: issue.property_city,
    guestName: issue.guest_name, guestPhone: issue.guest_phone, lang: issue.guest_lang,
    category: issue.category, title: issue.title, description: issue.description, descriptionEn: issue.description_en,
    severity: issue.severity, status: issue.status, aiPending: issue.ai_pending,
    entryPermission: issue.entry_permission, availability: issue.availability,
    assignedTechId: issue.assigned_tech_id, assignedName: issue.assigned_name,
    fixNote: issue.fix_note, fixParts: issue.fix_parts, fixCost: issue.fix_cost, rating: issue.rating, ratingComment: issue.rating_comment,
    createdAt: issue.created_at, escalatedAt: issue.escalated_at, closedAt: issue.closed_at,
    ...mediaOf(issue, photos, videos),
    alerts,
    messages: msgs.map((m) => ({
      id: m.id, role: m.role, at: m.created_at, who: m.tech_name, techId: m.tech_id,
      text: stripMark(m.body_en ?? m.body),
      original: m.body_en ? stripMark(m.body) : null,
    })),
  };
}

/** Adds a chat message, translating it for the other side when languages differ. */
export async function addMessage(issue: Pick<IssueRow, "id" | "guest_lang" | "account_id">, role: "guest" | "ai" | "staff" | "system", body: string, techId: string | null = null) {
  const foreign = issue.guest_lang !== "en";
  let bodyEn: string | null = null, bodyGuest: string | null = null;
  if (foreign && (role === "guest" || role === "ai")) bodyEn = await translate(stripMark(body), "en");
  if (foreign && (role === "staff" || role === "system")) bodyGuest = await translate(body, issue.guest_lang, "en");
  const t = await issueDb(issue);
  await t`insert into messages (issue_id, role, tech_id, body, body_en, body_guest) values (${issue.id}, ${role}, ${techId}, ${body}, ${bodyEn}, ${bodyGuest})`;
  await t`update issues set updated_at = now() where id = ${issue.id}`;
  if (role !== "guest") {
    // If the guest has left the page, text it to them so the conversation carries on.
    const [g] = await t<{ guest_phone: string }[]>`select guest_phone from issues where id = ${issue.id}`;
    if (g?.guest_phone) await textGuestIfAway({ id: issue.id, account_id: issue.account_id, guest_phone: g.guest_phone }, role === "ai" ? stripMark(body) : bodyGuest ?? body).catch((e) => console.error(e));
  }
}

/** Runs one troubleshooting turn of the assistant. Safe to call in the background. */
export async function runAssistant(issueId: string, accountId: string) {
  const t = await tenantDb(accountId);
  try {
    const issue = await loadIssue(issueId, accountId);
    if (!issue || issue.status !== "troubleshooting") return;
    if (!aiConfigured()) {
      await addMessage(issue, "ai", `Automatic troubleshooting isn't switched on yet, so I've passed this to the maintenance team.\n${ESCALATE_MARK}`);
      return;
    }
    const photos = await t<{ mime: string; data: Buffer }[]>`select mime, data from photos where issue_id = ${issueId} and kind in ('report', 'frame') order by created_at limit 6`;
    const msgs = await messagesOf(issue);
    const turns = msgs.filter((m) => m.role === "guest" || m.role === "ai").map((m) => ({ role: m.role as "guest" | "ai", text: m.body }));
    const s = await db();
    const [acct] = await s<{ emergency_phone: string | null; is_owner: boolean; plan_tier: string | null }[]>`select emergency_phone, is_owner, plan_tier from accounts where id = ${accountId}`;
    if (!guestAiIncluded(acct ?? {})) {
      // AI troubleshooting is in the Complete package; on other packages the report goes straight to the team.
      if (!turns.some((x) => x.role === "ai")) await addMessage(issue, "ai", `Thanks for reporting this. I've passed it to the maintenance team, who will be in touch shortly.\n${ESCALATE_MARK}`);
      return;
    }
    let reply: string;
    try {
      reply = await assistantReply({
        propertyName: issue.property_name, propertyNotes: [issue.property_notes, await assistantKnowledge(issue.property_id).catch(() => "")].filter((x) => x.trim()).join("\n\n"), category: issue.category,
        title: issue.title, description: issue.description, guestLang: issue.guest_lang, photos,
        hostEmergencyPhone: acct?.emergency_phone || null,
      }, turns);
    } catch (e) {
      console.error("assistant failed", e);
      reply = `Sorry, I couldn't think of the next step just now. You can send your message again, or escalate to the maintenance team.`;
    }
    await addMessage(issue, "ai", reply);
  } finally {
    await t`update issues set ai_pending = false where id = ${issueId}`;
  }
}
