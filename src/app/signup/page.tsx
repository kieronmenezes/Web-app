"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PLANS, buyablePlan } from "@/lib/plans";
import { PORTALS } from "@/lib/portals";
import Header from "@/components/Header";
import { api } from "@/components/client";

export default function SignupPage() {
  return <Suspense><Signup /></Suspense>;
}

function Signup() {
  const params = useSearchParams();
  const [plan, setPlan] = useState(buyablePlan(params.get("plan"))?.key ?? "pro");
  const chosen = PLANS.find((p) => p.key === plan)!;
  const [f, setF] = useState({ company: "", name: "", email: "", phone: "", password: "", website: "", terms: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy("Creating your account…");
    try { await api("/api/signup", { body: { ...f, plan, billing: "month" } }); window.location.href = "/staff"; }
    catch (x) { setErr((x as Error).message); setBusy(""); }
  }

  return (
    <>
      <Header />
      <main className="wrap">
        <div className="col">
          <div className="hero-band">
            <span className="label">Free · no card needed</span>
            <h1>Create your TrustiHost account</h1>
            <p>Sign up free and get your own private portal. Then connect your properties.</p>
          </div>

          <form className="panel" onSubmit={submit}>
            <div className="field"><span className="flabel">Your package</span>
              <div className="seg" role="group" aria-label="Package" style={{ alignSelf: "flex-start" }}>
                {PLANS.filter((p) => p.buyable).map((p) => <button key={p.key} type="button" aria-pressed={plan === p.key} onClick={() => setPlan(p.key)}>{p.name}</button>)}
              </div>
              <span className="muted small">{chosen.portals.map((k) => { const x = PORTALS.find((y) => y.key === k)!; return x.live ? x.name : `${x.name} (coming soon)`; }).join(", ")}. Free while sign-ups are open.</span>
            </div>
            <div className="field"><label htmlFor="co">Business name</label><input id="co" type="text" autoComplete="organization" value={f.company} onChange={set("company")} placeholder="e.g. Harbour Stays Ltd" /></div>
            <div className="field"><label htmlFor="nm">Your name</label><input id="nm" type="text" autoComplete="name" value={f.name} onChange={set("name")} /></div>
            <div className="field"><label htmlFor="em">Email (you&apos;ll sign in with this)</label><input id="em" type="email" autoComplete="email" value={f.email} onChange={set("email")} /></div>
            <div className="field"><label htmlFor="ph">Mobile for alerts</label><input id="ph" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} placeholder="+447700900123" /></div>
            <div className="field"><label htmlFor="pw">Password (10+ characters)</label><input id="pw" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} /></div>
            <input type="text" name="website" value={f.website} onChange={set("website")} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
            <label className="check" style={{ alignItems: "flex-start" }}><input type="checkbox" checked={f.terms} onChange={set("terms")} style={{ marginTop: 4 }} />
              <span>I agree to the TrustiHost terms.</span></label>
            {err && <p className="callout">{err}</p>}
            <button className="btn primary big" disabled={!!busy || !f.terms}>{busy ? <><span className="spin" /> {busy}</> : "Create my free account"}</button>
          </form>
          <p className="muted small" style={{ textAlign: "center" }}>Already have an account? <Link href="/staff">Sign in</Link></p>
        </div>
      </main>
    </>
  );
}
