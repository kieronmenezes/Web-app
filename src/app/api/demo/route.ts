import { db } from "@/lib/db";
import { handle, json, bad, str } from "@/lib/http";
import { alertDemoRequest } from "@/lib/alerts";
import { leadFromDemo } from "@/lib/leads";
import { HEARD_FROM } from "@/lib/heard-from";

export const dynamic = "force-dynamic";

const TIMES = ["Morning", "Afternoon", "Evening", "Any time"];

/** A visitor asks for a demo. Saved for the owner dashboard (and as a lead on its Leads tab), and the TrustiHost team is texted. */
export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (body.website) bad("Couldn't send your request.", 400); // hidden field only bots fill in
  const name = str(body.name, 80, "Your name");
  const email = str(body.email, 200, "Email").toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) bad("Enter a valid email address.");
  const phone = str(body.phone, 40, "Phone", false);
  const company = str(body.company, 100, "Business name", false);
  const message = str(body.message, 1000, "Message", false);
  const bestTime = TIMES.includes(body.bestTime) ? body.bestTime : "";
  const heardFrom = HEARD_FROM.includes(body.heardFrom) ? body.heardFrom : str(body.heardFromOther, 80, "Where you heard about us", false);
  const listings = Number.isInteger(body.listings) && body.listings > 0 && body.listings < 100000 ? body.listings : null;
  const s = await db();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from demo_requests where email = ${email} and created_at > now() - interval '1 hour'`;
  if (n >= 3) bad("Thanks, we already have your request. We'll be in touch soon.", 429);
  const [{ id }] = await s<{ id: string }[]>`insert into demo_requests (name, email, phone, company, listings, best_time, message, heard_from)
    values (${name}, ${email}, ${phone}, ${company}, ${listings}, ${bestTime}, ${message}, ${heardFrom}) returning id`;
  await leadFromDemo({ id, name, email, phone, company, listings, heardFrom, message });
  await alertDemoRequest({ name, company, phone, email, listings, bestTime });
  return json({ ok: true }, 201);
});
