import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { handle, json, bad } from "@/lib/http";
import { twilio, twilioReady } from "@/lib/alerts";

export const dynamic = "force-dynamic";

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** Sends a test text and/or phone call, to you or to someone on your team, so you can check Twilio works. Admins only. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  if (!twilioReady()) bad("Twilio isn't set up yet: add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER in Vercel, then redeploy.", 400);
  const b = await req.json().catch(() => ({}));
  const s = await db();
  const id = typeof b.techId === "string" && /^[0-9a-f-]{36}$/i.test(b.techId) ? b.techId : me.id;
  const [p] = await s<{ name: string; phone: string }[]>`select name, phone from technicians where id = ${id} and account_id = ${me.account_id} and active`;
  if (!p) bad("That person isn't on your team.", 404);
  if (!p.phone) bad(`${id === me.id ? "You don't" : `${p.name} doesn't`} have a mobile number saved. Add one on the Team page first.`);
  const out: Record<string, string> = {};
  if (b.sms !== false) {
    try { await twilio("Messages", { To: p.phone, Body: `TrustiHost test: maintenance text alerts are working for ${p.name}.` }); out.sms = "sent"; }
    catch (e) { out.sms = (e as Error).message; }
  }
  if (b.call !== false) {
    const say = `Hello ${p.name.split(" ")[0]}, this is the TrustiHost maintenance bot. This is a test call. Phone alerts for new guest reports are working.`;
    try { await twilio("Calls", { To: p.phone, Twiml: `<Response><Say voice="Polly.Amy">${xml(say)}</Say></Response>` }); out.call = "sent"; }
    catch (e) { out.call = (e as Error).message; }
  }
  return json({ to: p.phone, name: p.name, ...out });
});
