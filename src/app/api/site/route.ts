import { handle, json } from "@/lib/http";
import { getSetting } from "@/lib/site-settings";

export const dynamic = "force-dynamic";

/** Public website settings: currently just the Calendly link for booking demos. */
export const GET = handle(async () => json({ calendlyUrl: await getSetting("calendly_url").catch(() => "") }));
