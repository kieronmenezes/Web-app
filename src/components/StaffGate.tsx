"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Header from "./Header";
import AppShell from "./AppShell";
import AuthShell from "./AuthShell";
import EmailCode, { isMfa, type MfaStart } from "@/components/EmailCode";
import { api } from "./client";
import { isAppMode } from "./app-mode";

export type Me = { id: string; name: string; email: string; phone: string; is_admin: boolean; is_cleaner?: boolean; cleaning_only?: boolean; maintenance_only?: boolean; own_jobs_only?: boolean; account_id: string; account_name: string; is_owner: boolean; links?: string[] };
export type Account = {
  id: string; name: string; isOwner: boolean; status: string; usable: boolean; trialEndsAt: string | null; periodEndsAt: string | null;
  cancelAt: string | null; hasSubscription: boolean; listings: number; homes?: number; extras?: number; pricePence: number; billingInterval?: "month" | "year"; plan: string | null; billingReady: boolean;
  textAlertsOnly: boolean; address: string | null;
};
export type Services = { ai: boolean; alerts: boolean; repull?: boolean; videos?: boolean; inbox?: boolean; whatsapp?: boolean };
type MeResp = { me: Me | null; needsSetup: boolean; setupNeedsCode: boolean; account?: Account; wrongAddress?: string | null; services?: Services };

/** Shows sign-in (or first-run setup) until a team member is signed in, then renders the page. */
export default function StaffGate({ children }: { children: (me: Me, services: Services, account: Account, refresh: () => void) => React.ReactNode }) {
  const path = usePathname();
  const [state, setState] = useState<MeResp | null>(null);
  const [err, setErr] = useState("");
  const refresh = useCallback(() => api<MeResp>("/api/staff/me").then(setState).catch((e) => setErr(e.message)), []);
  useEffect(() => { refresh(); }, [refresh]);
  // Cleaning-only logins (e.g. a cleaning company) can only be in the Cleaning Portal.
  const lockedOut = !!state?.me?.cleaning_only && path !== "/cleaning" && !path.startsWith("/cleaning/") && path !== "/notifications";
  useEffect(() => { if (lockedOut) window.location.replace("/cleaning"); }, [lockedOut]);
  // Maintenance-only logins (a handyman or maintenance company) can only use Maintenance.
  const maintOut = !!state?.me?.maintenance_only && !["/staff", "/staff/account", "/notifications"].includes(path);
  useEffect(() => { if (maintOut) window.location.replace("/staff"); }, [maintOut]);
  // Cleaners (who aren't admins) start in the Cleaning Portal.
  useEffect(() => { if (state?.me && path === "/staff" && state.me.is_cleaner && !state.me.is_admin) window.location.replace("/cleaning"); }, [state, path]);
  // The TrustiHost owner starts in the Owner Portal straight after signing in.
  const [justSignedIn, setJustSignedIn] = useState(false);
  useEffect(() => { if (justSignedIn && state?.me?.is_owner && state.me.is_admin && path === "/staff") window.location.replace("/owner"); }, [justSignedIn, state, path]);

  // A cleaner who works for several hosts: a link with ?as=<their login at that host> moves them to that host first.
  const [switching, setSwitching] = useState(false);
  useEffect(() => {
    const me = state?.me;
    const as = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("as") : null;
    if (!me || !as) return;
    const clean = () => { const u = new URL(window.location.href); u.searchParams.delete("as"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); };
    if (as === me.id || !me.links?.includes(as)) { clean(); return; }
    setSwitching(true);
    api("/api/staff/switch", { body: { id: as } }).then(() => { clean(); return refresh(); }).finally(() => setSwitching(false));
  }, [state, refresh]);

  // Inside the iPhone app, signing in happens on the app's own screen (mobile number and texted code).
  const toApp = !!state && !state.me && !state.needsSetup && isAppMode();
  useEffect(() => { if (toApp) window.location.replace(`/app?next=${encodeURIComponent(path)}`); }, [toApp, path]);

  const signOut = async () => { await api("/api/staff/logout", { method: "POST" }).catch(() => {}); refresh(); };

  if (err) return <><Header /><main className="wrap"><div className="col"><p className="callout">{err}</p></div></main></>;
  if (!state) return <><Header /><main className="wrap"><div className="col"><p className="muted">Loading…</p></div></main></>;
  if (toApp) return <main className="ap"><p className="ap-wait">Opening…</p></main>;
  if (switching) return <><Header /><main className="wrap"><div className="col"><p className="muted">Opening…</p></div></main></>;
  if (lockedOut) return <><Header /><main className="wrap"><div className="col"><p className="muted">Opening your cleans…</p></div></main></>;
  if (state.me && state.services && state.account) {
    if (state.wrongAddress) return <><Header staff={state.me} onSignOut={signOut} /><main className="wrap"><div className="col"><section className="panel">
      <h1>This is {state.wrongAddress}&apos;s portal</h1>
      <p className="muted">You&apos;re signed in to {state.me.account_name}. Go to your own address to see your listings and jobs.</p>
      {state.account.address ? <a className="btn primary big" href={`${state.account.address}/staff`}>Go to {state.account.address.replace("https://", "")}</a> : null}
      <button className="btn" onClick={signOut}>Sign out</button></section></div></main></>;
    const blocked = !state.account.usable && path !== "/staff/billing" && path !== "/staff/settings";
    return <AppShell me={state.me} account={state.account} services={state.services} onSignOut={signOut}>{blocked
      ? <main className="wrap"><div className="col"><Paused me={state.me} account={state.account} /></div></main>
      : <Fragment key={state.me.id}>{children(state.me, state.services, state.account, refresh)}</Fragment>}</AppShell>;
  }
  return <AuthShell alt={state.needsSetup ? undefined : { href: "/signup", text: "New to TrustiHost?", cta: "Create an account" }}>
    {state.needsSetup ? <Setup needsCode={state.setupNeedsCode} done={refresh} /> : <Login done={() => { setJustSignedIn(true); refresh(); }} />}
  </AuthShell>;
}

function Paused({ me, account }: { me: Me; account: Account }) {
  const neverStarted = !account.hasSubscription;
  const payNow = neverStarted && me.is_admin && !me.cleaning_only && account.billingReady;
  // A new host who hasn't added a card yet goes straight to the card form.
  useEffect(() => { if (payNow) window.location.replace("/staff/billing?start=1"); }, [payNow]);
  if (payNow) return <p className="muted">Opening secure payment…</p>;
  return (
    <section className="panel">
      <span className="label">{account.name}</span>
      <h1>{neverStarted ? "Start your free trial" : "Your subscription has ended"}</h1>
      <p className="muted">{neverStarted
        ? "Add a card to start your 30-day free trial. You won't be charged until the trial ends, and you can cancel any time before then."
        : "Your listings' QR codes are paused, so guests can't send new reports. Restart your subscription to switch everything back on. Nothing has been deleted."}</p>
      {me.is_admin && !me.cleaning_only ? <a className="btn primary big" href={neverStarted ? "/staff/billing?start=1" : "/staff/billing"}>{neverStarted ? "Start free trial" : "Go to billing"}</a>
        : <p className="callout">Ask an admin on your team to sort out billing.</p>}
    </section>
  );
}

function Login({ done }: { done: () => void }) {
  const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<MfaStart | null>(null);
  const [welcome, setWelcome] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("email")) setEmail(q.get("email")!.slice(0, 200));
    if (q.get("welcome")) setWelcome(true);
    if (q.has("email") || q.has("welcome")) { q.delete("email"); q.delete("welcome"); window.history.replaceState(null, "", window.location.pathname + (q.size ? `?${q}` : "")); }
  }, []);
  if (code) return <EmailCode start={code} first={welcome} onDone={done} onBack={() => { setCode(null); setPw(""); setBusy(false); }} />;
  return (
    <form className="panel" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try {
        const r = await api("/api/staff/login", { body: { email, password: pw } });
        if (isMfa(r)) { setCode(r); setBusy(false); return; }
        done();
      } catch (x) {
        // A landlord using this sign-in by mistake: take them to their own portal.
        if (await api("/api/landlord/login", { body: { email, password: pw } }).then(() => true).catch(() => false)) { window.location.href = "/landlord"; return; }
        setErr((x as Error).message); setBusy(false);
      }
    }}>
      <span className="label">{welcome ? "Account created" : "Welcome back"}</span>
      <h1>{welcome ? "Your account is ready" : "Sign in to TrustiHost"}</h1>
      {!welcome && <p className="muted">Your properties, guests and team, all in one place.</p>}
      {welcome && <p className="callout ok">Sign in with the password you just chose. We&apos;ll email you a code to confirm your email address.</p>}
      <div className="field"><label htmlFor="em">Email</label><input id="em" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      <div className="field"><label htmlFor="pw">Password</label><input id="pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus={welcome} /></div>
      {err && <p className="callout">{err}</p>}
      <button className="btn primary big" disabled={busy || !email || !pw}>{busy ? "Signing in…" : "Sign in"}</button>
      <p className="muted small">Forgotten your password? Ask your host to set a new one.</p>
      <a className="au-switch" href="/landlord"><span><b>Are you a landlord?</b><small>Sign in to the Landlord Portal</small></span><i aria-hidden="true">→</i></a>
    </form>
  );
}

function Setup({ needsCode, done }: { needsCode: boolean; done: () => void }) {
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", setupCode: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="panel" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/staff/setup", { body: f }); done(); } catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <span className="label">First-time setup</span>
      <h1>Create the admin account</h1>
      <p className="muted">This is the first sign-in for your portal. The account you create here can add listings and team members.</p>
      {needsCode && <div className="field"><label htmlFor="sc">Setup code</label><input id="sc" type="password" value={f.setupCode} onChange={set("setupCode")} /><span className="muted small">The SETUP_CODE value from the app&apos;s settings.</span></div>}
      <div className="field"><label htmlFor="nm">Your name</label><input id="nm" type="text" autoComplete="name" value={f.name} onChange={set("name")} /></div>
      <div className="field"><label htmlFor="em2">Email</label><input id="em2" type="email" autoComplete="username" value={f.email} onChange={set("email")} /></div>
      <div className="field"><label htmlFor="mob">Mobile number for alerts</label><input id="mob" type="tel" placeholder="07700 900123" value={f.phone} onChange={set("phone")} /></div>
      <div className="field"><label htmlFor="pw2">Password (10+ characters)</label><input id="pw2" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} /></div>
      {err && <p className="callout">{err}</p>}
      <button className="btn primary big" disabled={busy}>{busy ? "Creating…" : "Create admin account"}</button>
    </form>
  );
}

export function ServiceWarnings({ services }: { services: Services }) {
  const missing = [
    !services.ai && "AI troubleshooting and translation are off (add ANTHROPIC_API_KEY).",
    !services.alerts && "Text and call alerts are off (add the TWILIO_ settings).",
    services.videos === false && "Guests can only send photos, not videos (connect a Vercel Blob store).",
  ].filter(Boolean) as string[];
  if (!missing.length) return null;
  return <div className="banner">{missing.join(" ")}</div>;
}
