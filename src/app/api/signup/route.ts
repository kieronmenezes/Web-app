import { e164, PHONE_HELP } from "@/lib/phone";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { domainTakesMail, mfaOn } from "@/lib/mfa";
import { handle, json, bad, str } from "@/lib/http";
import { buyablePlan, isInterval, periodPence } from "@/lib/plans";
import { chargingOn, readPaidCounts } from "@/lib/billing";
import { payToken } from "@/lib/signup-pay";
import { subdomainProblem, suggestSubdomain } from "@/lib/domains";
import { provisionTenantDb } from "@/lib/tenant";

export const dynamic = "force-dynamic";

/** A new host creates their account. With Stripe set up, the next step is paying by card, then they confirm their email and sign in. */
export const GET = handle(async () => json({ charging: await step("billing", () => chargingOn()) }));

/** Labels where sign-up failed, so the error reference says which step broke. */
const step = async <T>(stage: string, f: () => Promise<T>): Promise<T> => {
  try { return await f(); } catch (e) { if (e && typeof e === "object" && !("status" in e && (e as { status?: number }).status! < 500)) (e as { stage?: string }).stage ??= stage; throw e; }
};

export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (body.website) bad("Sign-up failed.", 400); // hidden field that only bots fill in
  const company = str(body.company, 100, "Business name");
  const name = str(body.name, 80, "Your name");
  const email = str(body.email, 200, "Email").toLowerCase();
  const typed = str(body.phone, 30, "Mobile number", false);
  const phone = typed ? e164(typed) ?? bad(PHONE_HELP) : "";
  const password = str(body.password, 200, "Password");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) bad("Enter a valid email address.");
  if (password.length < 10) bad("Use a password of at least 10 characters.");
  if (typeof body.password2 !== "string" || body.password2 !== password) bad("The two passwords don't match. Type the same password in both boxes.");
  if (!(await step("mail", () => domainTakesMail(email)))) bad("That email address can't receive email. Check it's typed correctly, as we'll send you a code to confirm it.");
  if (body.terms !== true) bad("Please accept the terms to continue.");
  const plan = buyablePlan(body.plan) ?? bad("Choose a package.");
  const paid = readPaidCounts(body);
  const status = (await chargingOn()) ? "incomplete" : "free";
  const interval = isInterval(body.billing) ? body.billing : "month";
  const s = await step("db", () => db());
  if ((await step("db", () => s`select 1 from technicians where lower(email) = ${email}`)).length) bad("There's already an account with that email. Sign in instead.", 409);
  const wanted = str(body.subdomain, 30, "Web address", false).toLowerCase();
  if (wanted) { const problem = await subdomainProblem(wanted); if (problem) bad(problem, 409); }
  const subdomain = wanted || (await step("address", () => suggestSubdomain(company)));
  const hash = await hashPassword(password);
  const techId = await step("save", () => s.begin(async (tx) => {
    const [a] = await tx<{ id: string }[]>`insert into accounts (name, plan_status, subdomain, contact_phone, plan_tier, price_pence, billing_interval, paid_homes, paid_rooms, paid_dups) values (${company}, ${status}, ${subdomain}, ${phone || null}, ${plan.key}, ${periodPence(plan.pence, interval)}, ${interval}, ${paid.homes}, ${paid.rooms}, ${paid.dups}) returning id`;
    const [t] = await tx<{ id: string }[]>`insert into technicians (account_id, name, email, phone, password_hash, is_admin) values (${a.id}, ${name}, ${email}, ${phone}, ${hash}, true) returning id`;
    return { techId: t.id, accountId: a.id };
  }));
  // The host's own database. Tried a few times: a host left on the shared database shows as "Shared" in the Owner Portal.
  for (let i = 0; i < 3 && !(await provisionTenantDb(techId.accountId)); i++) await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  // No session yet: they sign in next, and the first sign-in emails a code to confirm the address is theirs.
  return json({ ok: true, email, verify: mfaOn(), payToken: status === "free" ? null : await step("token", () => payToken(techId.accountId)) }, 201);
});
