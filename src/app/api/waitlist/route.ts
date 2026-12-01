import { db } from "@/lib/db";
import { handle, json, bad, str } from "@/lib/http";
import { PLANS } from "@/lib/plans";

export const dynamic = "force-dynamic";

/** Someone asks to be told when a package that isn't on sale yet (Starter) opens. */
export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (body.website) bad("Couldn't join the list.", 400); // hidden field only bots fill in
  const plan = PLANS.find((p) => p.key === body.plan && !p.buyable) ?? bad("That package is already available. Choose it to sign up.");
  const name = str(body.name, 80, "Your name");
  const email = str(body.email, 200, "Email").toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) bad("Enter a valid email address.");
  const company = str(body.company, 100, "Business name", false);
  const listings = Number.isInteger(body.listings) && body.listings > 0 && body.listings < 100000 ? body.listings : null;
  const s = await db();
  await s`insert into waitlist (plan, name, email, company, listings) values (${plan.key}, ${name}, ${email}, ${company}, ${listings})
    on conflict (plan, email) do update set name = excluded.name, company = excluded.company, listings = excluded.listings`;
  return json({ ok: true }, 201);
});
