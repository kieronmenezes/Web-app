"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PLANS, buyablePlan, isInterval, ANNUAL_SAVING_PCT, type Interval } from "@/lib/plans";
import { PORTALS } from "@/lib/portals";
import AuthShell from "@/components/AuthShell";
import { api } from "@/components/client";
import PaymentForm, { PayBadges } from "@/components/PaymentForm";
import ListingPicker, { type Counts } from "@/components/ListingPicker";

export default function SignupPage() {
  return <Suspense><Signup /></Suspense>;
}

function Signup() {
  const params = useSearchParams();
  const [plan, setPlan] = useState(buyablePlan(params.get("plan"))?.key ?? "pro");
  const chosen = PLANS.find((p) => p.key === plan)!;
  const [billing, setBilling] = useState<Interval>(isInterval(params.get("billing")) ? (params.get("billing") as Interval) : "month");
  const [charging, setCharging] = useState<boolean | null>(null);
  const n = (k: string, d: number) => { const v = Number(params.get(k)); return Number.isInteger(v) && v >= 0 ? v : d; };
  const [counts, setCounts] = useState<Counts>({ homes: Math.max(1, n("listings", 1)), rooms: n("rooms", 0), dups: n("dups", 0) });
  useEffect(() => { api<{ charging: boolean }>("/api/signup").then((r) => setCharging(r.charging)).catch(() => setCharging(false)); }, []);
  const [f, setF] = useState({ company: "", name: "", email: "", phone: "", password: "", password2: "", website: "", terms: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [pay, setPay] = useState<{ token: string; email: string; clientSecret?: string; publishableKey?: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const missing = ([["company", "Business name"], ["name", "Your name"], ["email", "Email"], ["password", "Password"], ["password2", "Confirm password"]] as const).filter(([k]) => !String(f[k]).trim()).map(([, l]) => l);
    if (missing.length) { setErr(`Please fill in: ${missing.join(", ")}.`); return; }
    if (f.password.length < 10) { setErr("Use a password of at least 10 characters."); return; }
    if (f.password !== f.password2) { setErr("The two passwords don't match. Type the same password in both boxes."); return; }
    setBusy("Creating your account…");
    try {
      const r = await api<{ email: string; payToken: string | null }>("/api/signup", { body: { ...f, plan, billing, ...counts } });
      if (r.payToken) {
        // Step 2: the card, straight away. Stripe's form shows here, or we go to Stripe's own page.
        setBusy("Loading secure payment…");
        let c: { clientSecret?: string; publishableKey?: string; url?: string };
        try { c = await api("/api/signup/pay", { body: { token: r.payToken } }); }
        catch (x) {
          // The account exists now, so trying sign-up again would say the email is taken. Paying happens after sign-in instead.
          setErr(`Your account was created, but the payment form didn't load. ${(x as Error).message} Sign in with ${r.email} to pay and open your portal.`);
          setBusy(""); return;
        }
        if (c.url) { window.location.href = c.url; return; }
        setPay({ token: r.payToken, email: r.email, clientSecret: c.clientSecret, publishableKey: c.publishableKey });
        setBusy(""); window.scrollTo({ top: 0 });
        return;
      }
      // Next: sign in, and the first sign-in emails a code to confirm the address.
      window.location.href = `/home?welcome=1&email=${encodeURIComponent(r.email)}`;
    }
    catch (x) { setErr((x as Error).message); setBusy(""); }
  }

  return (
    <AuthShell alt={{ href: "/staff", text: "Already have an account?", cta: "Sign in" }}>
          <div className="au-intro">
            <span className="label">{charging ? "Pay by card · cancel any time" : "Create your account"}</span>
            <h1>{charging ? "Get started with TrustiHost" : "Create your account"}</h1>
            <p className="muted">Get your own private TrustiHost portal in a minute. Then connect your properties.</p>
            {charging && <ol className="su-steps" aria-label="Three steps">
              <li className={pay ? "done" : "on"}><b>{pay ? "✓" : "1"}</b>Your details</li><li className={pay ? "on" : ""}><b>2</b>Pay</li><li><b>3</b>Confirm email</li>
            </ol>}
          </div>
          {pay ? (
            <section className="panel su-pay">
              <div className="row" style={{ justifyContent: "space-between", gap: 10 }}><b>Pay by card</b><PayBadges /></div>
              <p className="muted small" style={{ margin: 0 }}>Your first payment is taken now. Monthly plans have no commitment: cancel any time from Billing. Card details go straight to Stripe; TrustiHost never sees them.</p>
              {pay.clientSecret && pay.publishableKey
                ? <PaymentForm clientSecret={pay.clientSecret} publishableKey={pay.publishableKey} fallback={async () => (await api<{ url?: string }>("/api/signup/pay", { body: { token: pay.token, embedded: false } })).url} />
                : <p className="callout">The payment form couldn&apos;t load. Sign in and you&apos;ll be asked for your card there.</p>}
              <a className="muted small" href={`/home?welcome=1&email=${encodeURIComponent(pay.email)}`}>Having trouble? Sign in and add your card later</a>
            </section>
          ) : (
          <form className="panel" onSubmit={submit} noValidate>
            <p className="muted small" style={{ margin: 0 }}>Fields marked <span className="req">*</span> are required.</p>
            <div className="field"><span className="flabel">Your package</span>
              <div className="seg" role="group" aria-label="Package" style={{ alignSelf: "flex-start" }}>
                {PLANS.filter((p) => p.buyable).map((p) => <button key={p.key} type="button" aria-pressed={plan === p.key} onClick={() => setPlan(p.key)}>{p.name}</button>)}
              </div>
              {charging && <div className="seg" role="group" aria-label="Billing" style={{ alignSelf: "flex-start" }}>
                <button type="button" aria-pressed={billing === "month"} onClick={() => setBilling("month")}>Monthly</button>
                <button type="button" aria-pressed={billing === "year"} onClick={() => setBilling("year")}>Yearly · save {ANNUAL_SAVING_PCT}%</button>
              </div>}
              <span className="muted small">{chosen.portals.map((k) => { const x = PORTALS.find((y) => y.key === k)!; return x.live ? x.name : `${x.name} (coming soon)`; }).join(", ")}.{" "}
                {charging ? "You pay on the next step." : "Free while sign-ups are open."}</span>
            </div>
            {charging && <div className="field"><span className="flabel">How many listings? <span className="req" aria-hidden="true">*</span></span>
              <ListingPicker value={counts} onChange={setCounts} packagePence={chosen.pence} roomPence={chosen.roomPence} billing={billing} /></div>}
            <div className="field"><label htmlFor="co">Business name <span className="req" aria-hidden="true">*</span></label><input id="co" type="text" required autoComplete="organization" value={f.company} onChange={set("company")} placeholder="e.g. Harbour Stays Ltd" /></div>
            <div className="field"><label htmlFor="nm">Your name <span className="req" aria-hidden="true">*</span></label><input id="nm" type="text" required autoComplete="name" value={f.name} onChange={set("name")} /></div>
            <div className="field"><label htmlFor="em">Email <span className="req" aria-hidden="true">*</span></label><input id="em" type="email" required autoComplete="email" value={f.email} onChange={set("email")} placeholder="you@yourbusiness.co.uk" />
              <span className="muted small">Use a real email you can open. You&apos;ll sign in with it, and we&apos;ll email you a code to confirm it.</span></div>
            <div className="field"><label htmlFor="ph">Mobile for alerts <span className="muted small">(optional)</span></label><input id="ph" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} placeholder="07700 900123" /></div>
            <div className="field"><label htmlFor="pw">Password <span className="req" aria-hidden="true">*</span></label><input id="pw" type="password" required minLength={10} autoComplete="new-password" value={f.password} onChange={set("password")} />
              <span className={`small ${f.password && f.password.length < 10 ? "su-bad" : "muted"}`}>At least 10 characters.</span></div>
            <div className="field"><label htmlFor="pw2">Confirm password <span className="req" aria-hidden="true">*</span></label><input id="pw2" type="password" required autoComplete="new-password" value={f.password2} onChange={set("password2")} aria-invalid={!!f.password2 && f.password2 !== f.password} />
              {f.password2 && <span className={`small ${f.password2 === f.password ? "su-good" : "su-bad"}`}>{f.password2 === f.password ? "✓ Passwords match" : "Passwords don't match yet"}</span>}</div>
            <input type="text" name="website" value={f.website} onChange={set("website")} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
            <label className="check" style={{ alignItems: "flex-start" }}><input type="checkbox" checked={f.terms} onChange={set("terms")} style={{ marginTop: 4 }} />
              <span>I agree to the TrustiHost terms. <span className="req" aria-hidden="true">*</span>
                <small className="muted" style={{ display: "block", marginTop: 4 }}>Duplicate listings and Complete room prices apply only when they really are the same home or rooms in one house. If listings turn out to be separate homes, they&apos;re billed as separate homes and the difference can be charged back to when they were grouped.</small></span></label>
            {err && <p className="callout">{err}</p>}
            <button className="btn primary big" disabled={!!busy || !f.terms}>{busy ? <><span className="spin" /> {busy}</> : charging ? "Continue" : "Create my free account"}</button>
          </form>
          )}
    </AuthShell>
  );
}
