import { db } from "./db";
import { bad } from "./http";

/** Settings for the public website that the TrustiHost owner changes from the Hosts dashboard. */
export async function getSetting(key: string) {
  const s = await db();
  const [r] = await s<{ value: string }[]>`select value from site_settings where key = ${key}`;
  return r?.value ?? "";
}

export async function setSetting(key: string, value: string) {
  const s = await db();
  await s`insert into site_settings (key, value) values (${key}, ${value}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
}

/** Accepts a Calendly scheduling link such as https://calendly.com/your-name/30min. Empty switches the booking calendar off. */
export function cleanCalendlyUrl(v: unknown): string {
  const raw = typeof v === "string" ? v.trim() : "";
  if (!raw) return "";
  let u: URL;
  try { u = new URL(raw.startsWith("http") ? raw : `https://${raw}`); } catch { return bad("That doesn't look like a Calendly link. It should look like https://calendly.com/your-name/30min"); }
  if (u.hostname !== "calendly.com" && u.hostname !== "www.calendly.com") bad("Paste your Calendly link. It should start with https://calendly.com/");
  const path = u.pathname.replace(/\/+$/, "");
  if (!/^\/[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)?$/.test(path)) bad("Paste the link to your Calendly page or event, e.g. https://calendly.com/your-name/30min");
  return `https://calendly.com${path}`;
}
