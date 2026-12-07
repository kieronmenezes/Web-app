/**
 * Phone numbers as people type them → the +447700900123 form texts and WhatsApp need.
 * UK numbers can be typed the usual way (07700 900123, 7700 900123, +44 (0)7700 900123, 0044…); the +44 is added for you.
 * Irish mobiles typed as 085 123 4567 get +353. Any other country needs its code (+1…, +33…).
 * Returns null if it isn't a phone number.
 */
export function e164(raw: string | null | undefined): string | null {
  let n = (raw || "").trim().replace(/^tel:/i, "").replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
  if (!n) return null;
  if (n.startsWith("00")) n = "+" + n.slice(2);
  if (n.startsWith("+")) n = "+" + n.slice(1).replace(/\+/g, "");
  if (/^\+440\d{10}$/.test(n)) n = "+44" + n.slice(4);          // +44 07700 900123
  else if (/^0\d{10}$/.test(n)) n = "+44" + n.slice(1);         // 07700 900123 (UK)
  else if (/^7\d{9}$/.test(n)) n = "+44" + n;                    // 7700 900123 (UK mobile without the 0)
  else if (/^44\d{10}$/.test(n)) n = "+" + n;                    // 447700900123
  else if (/^08[35-9]\d{7}$/.test(n)) n = "+353" + n.slice(1);  // 085 123 4567 (Irish mobile)
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
}

/** The friendly message when a number can't be understood. */
export const PHONE_HELP = "That doesn't look like a phone number. Type it the way you'd dial it, like 07700 900123. For a number outside the UK, start with its country code, like +353 85 123 4567.";
