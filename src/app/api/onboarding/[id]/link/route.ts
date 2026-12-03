import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { obDb, getOnboarding, newLink, currentLink, logEvent } from "@/lib/onboarding";
import { twilio, twilioReady } from "@/lib/alerts";
import { e164 } from "@/lib/guest-sms";

export const dynamic = "force-dynamic";

/**
 * { action: "sent", via }   records that the host shared the link (copied, emailed, WhatsApp)
 * { action: "text" }        texts the link to the contact
 * { action: "new" }         replaces the link (the old one stops working)
 * { action: "off" }         switches the link off
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  const t = await obDb(me.account_id);
  const o = await getOnboarding(t, id);
  const b = await req.json().catch(() => ({}));
  const markSent = async (via: string) => {
    await t`update onboardings set sent_at = coalesce(sent_at, now()), status = case when status = 'draft' then 'sent' else status end, updated_at = now() where id = ${id}`;
    await logEvent(t, id, me.name, `Sent the link (${via})`);
  };
  if (b.action === "new") {
    const link = await newLink(me.account_id, t, id);
    await logEvent(t, id, me.name, "Made a new link (the old one no longer works)");
    return json({ link });
  }
  if (b.action === "off") {
    await t`update onboardings set link_on = false, updated_at = now() where id = ${id}`;
    await logEvent(t, id, me.name, "Switched the link off");
    return json({ link: null });
  }
  const link = (await currentLink(me.account_id, o)) ?? (await newLink(me.account_id, t, id));
  if (b.action === "text") {
    const to = e164(o.contact_phone);
    if (!to) bad("Add a mobile number for the contact first.");
    if (!twilioReady()) bad("Texting isn't set up yet. Copy the link and send it yourself.");
    const first = o.contact_name.split(/\s+/)[0] || "there";
    await twilio("Messages", { To: to, Body: `${me.account_name}: Hi ${first}, here's your private link to hand over ${o.name}. Save as you go and come back any time.\n\n${link}` })
      .catch(() => bad("The text couldn't be sent. Check the number and try again."));
    await markSent("text");
    return json({ link, texted: true });
  }
  if (b.action === "sent") { await markSent(String(b.via || "link").slice(0, 20)); return json({ link }); }
  bad("Unknown action.");
});
