import { registerGuestThread, textReportLink } from "@/lib/guest-sms";
import { after } from "next/server";
import { db } from "@/lib/db";
import { handle, json, bad, str, readPhotos } from "@/lib/http";
import { newGuestToken } from "@/lib/auth";
import { isLang } from "@/lib/languages";
import { triage, translate } from "@/lib/ai";
import { runAssistant } from "@/lib/issues";
import { tenantDb } from "@/lib/tenant";
import { accountForRequest } from "@/lib/domains";
import { alertNewReport } from "@/lib/alerts";
import { CATEGORIES } from "@/lib/categories";
import { requireReportingOpen } from "@/lib/billing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A guest submits a new report (multipart form with up to 4 photos). */
export const POST = handle(async (req: Request) => {
  const form = await req.formData().catch(() => bad("Send the report as a form."));
  const slug = str(form.get("property"), 80, "Property");
  const guestName = str(form.get("guestName"), 80, "Your name");
  const guestPhone = str(form.get("guestPhone"), 30, "Phone number", false);
  const category = str(form.get("category"), 40, "Type of issue");
  if (!CATEGORIES.includes(category)) bad("Choose a type of issue from the list.");
  const title = str(form.get("title"), 100, "Short title");
  const description = str(form.get("description"), 2000, "Description");
  const langRaw = form.get("lang");
  const lang = isLang(langRaw) ? langRaw : "en";
  const photos = await readPhotos(form, "photos", 4);
  const frames = await readPhotos(form, "frames", 2); // still frames from the guest's videos, so the assistant can see them

  const s = await db();
  const [property] = await s<{ id: string; name: string; account_id: string }[]>`select id, name, account_id from properties where slug = ${slug} and active`;
  if (!property) bad("That property isn't available. Choose your property again.", 404);
  const here = await accountForRequest(req);
  if (here && here.id !== property.account_id) bad("That property isn't available. Choose your property again.", 404);
  await requireReportingOpen(property.account_id);

  const { token, hash } = newGuestToken();
  const t = await tenantDb(property.account_id); // the host's own database
  const [issue] = await t<{ id: string; ref: number }[]>`
    insert into issues (property_id, guest_name, guest_phone, guest_lang, guest_token_hash, category, title, description, ai_pending)
    values (${property.id}, ${guestName}, ${guestPhone}, ${lang}, ${hash}, ${category}, ${title}, ${description}, true)
    returning id, ref`;
  await s`insert into issue_index (issue_id, account_id) values (${issue.id}, ${property.account_id})`;
  for (const p of photos) await t`insert into photos (issue_id, kind, mime, data) values (${issue.id}, 'report', ${p.mime}, ${p.data})`;
  const frameIds: string[] = [];
  for (const p of frames) {
    const [r] = await t<{ id: string }[]>`insert into photos (issue_id, kind, mime, data) values (${issue.id}, 'frame', ${p.mime}, ${p.data}) returning id`;
    frameIds.push(r.id);
  }

  after(async () => {
    // Text the guest their private link, so they can leave the page and keep in touch.
    if (await registerGuestThread(issue.id, property.account_id, guestPhone).catch(() => null))
      await textReportLink({ id: issue.id, ref: issue.ref, token, property: property.name, phone: guestPhone, lang, accountId: property.account_id }).catch((e) => console.error(e));
    // Urgency + English copy for the team, then alert everyone, then the assistant's first reply.
    const [tri, titleEn, descEn] = await Promise.all([
      triage({ category, title, description }),
      lang === "en" ? null : translate(title, "en"),
      lang === "en" ? null : translate(description, "en"),
    ]);
    await t`update issues set severity = ${tri.severity}, description_en = ${descEn ? `${titleEn ? titleEn + "\n\n" : ""}${descEn}` : null} where id = ${issue.id}`;
    await Promise.allSettled([
      alertNewReport({ id: issue.id, ref: issue.ref, property: property.name, title: titleEn ?? title, severity: tri.severity, category, accountId: property.account_id }),
      runAssistant(issue.id, property.account_id),
    ]);
  });

  return json({ id: issue.id, ref: issue.ref, token, frameIds }, 201);
});
