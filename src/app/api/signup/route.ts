import { db } from "@/lib/db";
import { hashPassword, startSession } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { billingConfigured } from "@/lib/billing";
import { buyablePlan, isInterval, periodPence } from "@/lib/plans";
import { subdomainProblem, suggestSubdomain } from "@/lib/domains";
import { provisionTenantDb } from "@/lib/tenant";

export const dynamic = "force-dynamic";

/** A new host creates their account. Next they add a card in Stripe Checkout to start the 30-day trial. */
export const POST = handle(async (req: Request) => {
  if (!billingConfigured()) bad("Sign-ups aren't open yet. Please check back soon.", 503);
  const body = await req.json().catch(() => ({}));
  if (body.website) bad("Sign-up failed.", 400); // hidden field that only bots fill in
  const company = str(body.company, 100, "Business name");
  const name = str(body.name, 80, "Your name");
  const email = str(body.email, 200, "Email").toLowerCase();
  const phone = str(body.phone, 30, "Mobile number", false).replace(/[\s-]/g, "");
  const password = str(body.password, 200, "Password");
  if (!/^\S+@\S+\.\S+$/.test(email)) bad("Enter a valid email address.");
  if (password.length < 10) bad("Use a password of at least 10 characters.");
  if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) bad("Enter your mobile in international format, like +447700900123.");
  if (body.terms !== true) bad("Please accept the terms to continue.");
  const plan = buyablePlan(body.plan) ?? bad("Choose the Pro or Complete package.");
  const interval = isInterval(body.billing) ? body.billing : "month";
  const s = await db();
  if ((await s`select 1 from technicians where lower(email) = ${email}`).length) bad("There's already an account with that email. Sign in instead.", 409);
  const wanted = str(body.subdomain, 30, "Web address", false).toLowerCase();
  if (wanted) { const problem = await subdomainProblem(wanted); if (problem) bad(problem, 409); }
  const subdomain = wanted || (await suggestSubdomain(company));
  const hash = await hashPassword(password);
  const techId = await s.begin(async (tx) => {
    const [a] = await tx<{ id: string }[]>`insert into accounts (name, plan_status, subdomain, contact_phone, plan_tier, price_pence, billing_interval) values (${company}, 'incomplete', ${subdomain}, ${phone || null}, ${plan.key}, ${periodPence(plan.pence, interval)}, ${interval}) returning id`;
    const [t] = await tx<{ id: string }[]>`insert into technicians (account_id, name, email, phone, password_hash, is_admin) values (${a.id}, ${name}, ${email}, ${phone}, ${hash}, true) returning id`;
    return { techId: t.id, accountId: a.id };
  });
  await provisionTenantDb(techId.accountId); // the host's own database; falls back to the shared one if the server won't allow it
  await startSession(techId.techId, req);
  return json({ ok: true }, 201);
});
