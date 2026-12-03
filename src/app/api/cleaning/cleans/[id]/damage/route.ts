import { after } from "next/server";
import { db } from "@/lib/db";
import { requireStaff, newGuestToken } from "@/lib/auth";
import { handle, json, bad, str, readPhotos } from "@/lib/http";
import { loadClean, requireCleaningPlan } from "@/lib/cleaning";
import { CATEGORIES } from "@/lib/categories";
import { addMessage } from "@/lib/issues";
import { alertEscalated } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** A cleaner reports damage or something broken: it goes straight into the Maintenance queue with photos. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t, clean } = await loadClean(me, id);
  const form = await req.formData().catch(() => bad("Send the report as a form."));
  const title = str(form.get("title"), 100, "What's wrong");
  const description = str(form.get("description"), 2000, "Details", false) || title;
  const category = str(form.get("category"), 40, "Type", false) || "Other";
  if (!CATEGORIES.includes(category)) bad("Choose a type from the list.");
  const photos = await readPhotos(form, "photos", 4);
  const s = await db();
  const [prop] = await s<{ name: string }[]>`select name from properties where id = ${clean.property_id}`;
  const { hash } = newGuestToken(); // no guest link for staff reports
  const [issue] = await t<{ id: string; ref: number }[]>`
    insert into issues (property_id, guest_name, guest_lang, guest_token_hash, category, title, description, status, escalated_at, severity)
    values (${clean.property_id}, ${"Cleaner: " + me.name}, 'en', ${hash}, ${category}, ${title}, ${description}, 'escalated', now(), 'routine') returning id, ref`;
  await s`insert into issue_index (issue_id, account_id) values (${issue.id}, ${me.account_id})`;
  for (const p of photos) {
    await t`insert into photos (issue_id, kind, mime, data) values (${issue.id}, 'report', ${p.mime}, ${p.data})`;
    await t`insert into clean_media (clean_id, stage, kind, mime, data, size) values (${id}, 'damage', 'photo', ${p.mime}, ${p.data}, ${p.data.length})`;
  }
  await addMessage({ id: issue.id, guest_lang: "en", account_id: me.account_id }, "system", `Reported by ${me.name} during a turnover clean.`);
  after(() => alertEscalated({ id: issue.id, ref: issue.ref, property: prop?.name ?? "", title: `Damage found while cleaning: ${title}`, entry: "Team access", availability: null, accountId: me.account_id }));
  return json({ id: issue.id, ref: issue.ref }, 201);
});
