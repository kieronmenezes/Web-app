/**
 * Sends email from TrustiHost (sign-in codes and the like) through Resend.
 * Set RESEND_API_KEY in Vercel, and EMAIL_FROM to an address on a domain you've verified in Resend,
 * e.g. "TrustiHost <no-reply@trustihost.com>".
 */
const API = () => (process.env.EMAIL_API_BASE || "https://api.resend.com").replace(/\/$/, "");
export const emailReady = () => !!process.env.RESEND_API_KEY?.trim();
const from = () => process.env.EMAIL_FROM?.trim() || "TrustiHost <no-reply@trustihost.com>";

export async function sendEmail(to: string, subject: string, text: string, html?: string) {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) throw new Error("Email isn't set up (RESEND_API_KEY is missing).");
  const res = await fetch(`${API()}/emails`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: from(), to: [to], subject, text, ...(html ? { html } : {}) }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    console.error("email send failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw new Error("We couldn't send the email. Please try again in a minute.");
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A simple, readable email with one big code in it. */
export function codeEmail(name: string, code: string, first: boolean) {
  const hello = name ? `Hi ${name.split(" ")[0]},` : "Hi,";
  const why = first ? "Here's the code to confirm your email and finish signing in to TrustiHost for the first time."
    : "Here's your weekly code to sign in to TrustiHost. For your security, we ask for one every 7 days.";
  const text = `${hello}\n\n${why}\n\n${code}\n\nIt expires in 10 minutes. If you didn't try to sign in, you can ignore this email, but consider changing your password.\n\nTrustiHost`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#14251b">
<p style="font-size:20px;font-weight:700;color:#0b3d23;margin:0 0 16px">TrustiHost</p>
<p>${esc(hello)}</p><p>${esc(why)}</p>
<p style="font-size:34px;font-weight:700;letter-spacing:8px;background:#eef4ef;border-radius:12px;padding:16px;text-align:center;margin:20px 0">${code}</p>
<p style="color:#5b6b61;font-size:14px">It expires in 10 minutes. If you didn't try to sign in, you can ignore this email, but consider changing your password.</p></div>`;
  return { subject: `${code} is your TrustiHost sign-in code`, text, html };
}
