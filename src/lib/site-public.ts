import { currentStaff } from "./auth";
import { siteByHandle } from "./booking-site";

/** The website for a public page or request: live sites for everyone, and switched-off sites for their own host (preview). */
export async function liveSite(handle: string) {
  const site = await siteByHandle(handle);
  if (!site) return null;
  if (site.enabled) return { ...site, preview: false };
  const me = await currentStaff().catch(() => null);
  return me && me.account_id === site.account_id ? { ...site, preview: true } : null;
}
