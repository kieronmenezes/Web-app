/** A UK or international mobile number in +447700900123 form, or null if it isn't one. */
export function e164(raw: string | null | undefined): string | null {
  let n = (raw || "").replace(/[\s().-]/g, "");
  if (n.startsWith("00")) n = "+" + n.slice(2);
  else if (/^0\d{10}$/.test(n)) n = "+44" + n.slice(1);
  else if (/^44\d{10}$/.test(n)) n = "+" + n;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
}
