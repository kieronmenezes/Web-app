import { requireOwner } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { cleanCalendlyUrl, getSetting, setSetting } from "@/lib/site-settings";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireOwner();
  return json({ calendlyUrl: await getSetting("calendly_url") });
});

/** The TrustiHost owner saves the Calendly link shown in the website's demo section. */
export const PUT = handle(async (req: Request) => {
  await requireOwner();
  const body = await req.json().catch(() => ({}));
  const calendlyUrl = cleanCalendlyUrl(body.calendlyUrl);
  await setSetting("calendly_url", calendlyUrl);
  return json({ calendlyUrl });
});
