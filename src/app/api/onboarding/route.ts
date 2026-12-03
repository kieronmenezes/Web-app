import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { obDb, summarise, logEvent, newLink, type Onboarding } from "@/lib/onboarding";
import { ITEM, PRESETS, type Source } from "@/lib/onboarding-items";

export const dynamic = "force-dynamic";

/** Every onboarding with its progress, plus compliance warnings across them. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const t = await obDb(me.account_id);
  const rows = await t<Onboarding[]>`select *, to_char(due_date, 'YYYY-MM-DD') as due_date from onboardings order by (status = 'archived'), unseen desc, updated_at desc limit 300`;
  const ids = rows.map((r) => r.id);
  const answers = ids.length ? await t<{ onboarding_id: string; item_key: string; status: string; expires_on: string | null; data: Record<string, unknown> | null }[]>`
    select onboarding_id, item_key, status, to_char(expires_on, 'YYYY-MM-DD') as expires_on, data from onboarding_answers where onboarding_id = any(${ids})` : [];
  const files = ids.length ? await t<{ onboarding_id: string; item_key: string }[]>`select onboarding_id, item_key from onboarding_files where onboarding_id = any(${ids})` : [];
  const s = await db();
  const props = await s<{ id: string; name: string }[]>`select id, name from properties where account_id = ${me.account_id} order by name`;
  const pname = new Map(props.map((p) => [p.id, p.name]));
  const alerts: { id: string; name: string; item: string; title: string; state: string; expires: string | null; note?: string }[] = [];
  const list = rows.map((o) => {
    const a = answers.filter((x) => x.onboarding_id === o.id).map((x) => ({ ...x, data: x.data ?? {}, host_note: "", issued_on: null, updated_by: "", updated_at: new Date() })) as never;
    const sum = summarise(o, a, files.filter((f) => f.onboarding_id === o.id));
    if (o.status !== "archived" && (o.status === "live" || o.submitted_at || sum.provided)) {
      for (const c of sum.checks) if (["expired", "soon", "problem"].includes(c.state)) alerts.push({ id: o.id, name: o.name, item: c.key, title: c.title, state: c.state, expires: c.expires, note: c.note });
    }
    return {
      id: o.id, name: o.name, city: o.city, postcode: o.postcode, source: o.source, contact_name: o.contact_name, contact_company: o.contact_company,
      status: o.status, unseen: o.unseen, due_date: o.due_date, updated_at: o.updated_at, landlord_at: o.landlord_at, property: o.property_id ? pname.get(o.property_id) ?? null : null,
      total: sum.total, provided: sum.provided, approved: sum.approved, review: sum.review, progress: sum.progress, score: sum.score, stage: sum.stage,
      issues: sum.checks.filter((c) => ["expired", "problem"].includes(c.state)).length,
    };
  });
  const rank = { expired: 0, problem: 1, soon: 2 } as Record<string, number>;
  alerts.sort((x, y) => rank[x.state] - rank[y.state] || String(x.expires).localeCompare(String(y.expires)));
  return json({ onboardings: list, alerts, properties: props });
});

/** Starts onboarding a property. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const source: Source = ["landlord", "agent", "self"].includes(b.source) ? b.source : "landlord";
  const s = await db();
  let propertyId: string | null = null, name = str(b.name, 120, "Property name", false);
  let address = str(b.address, 300, "Address", false), city = str(b.city, 80, "Town or city", false);
  if (b.propertyId) {
    const [p] = await s<{ id: string; name: string; address: string; city: string }[]>`select id, name, address, city from properties where id = ${String(b.propertyId)} and account_id = ${me.account_id}`;
    if (!p) bad("That property wasn't found.");
    propertyId = p.id; name ||= p.name; address ||= p.address; city ||= p.city;
  }
  if (!name) bad("Give the property a name, like \"12 Camden Road\".");
  const items = Array.isArray(b.items) ? [...new Set((b.items as unknown[]).map(String).filter((k) => ITEM[k]))] : PRESETS[source];
  if (!items.length) bad("Pick at least one thing to collect.");
  const due = typeof b.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
  const t = await obDb(me.account_id);
  const [o] = await t<{ id: string }[]>`insert into onboardings (property_id, name, address, city, postcode, source, contact_name, contact_company, contact_email, contact_phone, items, note, due_date, created_by, status, live_at)
    values (${propertyId}, ${name}, ${address}, ${city}, ${str(b.postcode, 12, "Postcode", false).toUpperCase()}, ${source},
      ${source === "self" ? me.name : str(b.contactName, 120, "Contact name", false)}, ${str(b.company, 120, "Company", false)},
      ${source === "self" ? me.email : str(b.email, 200, "Email", false)}, ${source === "self" ? me.phone : str(b.phone, 30, "Phone", false)},
      ${items}, ${str(b.note, 1000, "Message", false)}, ${due}, ${me.name}, 'draft', null) returning id`;
  await logEvent(t, o.id, me.name, `Started onboarding ${name}`);
  const link = await newLink(me.account_id, t, o.id);
  return json({ id: o.id, link }, 201);
});
