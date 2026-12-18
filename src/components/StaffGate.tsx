"use client";
import Loader from "./Loader";
import { Fragment, useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Header from "./Header";
import AppShell from "./AppShell";
import AuthShell from "./AuthShell";
import EmailCode, { isMfa, type MfaStart } from "@/components/EmailCode";
import { api, reportError } from "./client";
import { isAppMode, useNativeApp } from "./app-mode";
import PayGate from "./PayGate";
import Link from "next/link";
import { PORTALS, type PortalKey } from "@/lib/portals";
import { PLANS } from "@/lib/plans";
import { allowed, needs, pagePortal } from "@/lib/plan-gate";

/** Shown in place of a feature the host's package doesn't include. */
function Locked({ k, admin, plan }: { k: PortalKey; admin: boolean; plan: string | null }) {
  const p = PORTALS.find((x) => x.key === k)!;
  const now = PLANS.find((x) => x.key === (plan ?? "pro"))?.name ?? "current";
  return <main className="wrap"><div className="col"><section className="lock-card">
    <span className="lock-badge">{needs(k)} package</span>
    <h1>{p.name}</h1>
    <p className="muted">{p.blurb}</p>
    <ul className="lock-list">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
    <p>{p.name} isn&apos;t included in your {now} package. It&apos;s part of {PLANS.filter((x) => x.buyable && x.portals.includes(k)).map((x) => x.name).join(" and ")}.</p>
    {admin ? <Link className="btn primary" href="/staff/billing">See packages and upgrade</Link> : <p className="muted small">Ask an admin on your account to upgrade on the Billing page.</p>}
  </section></div></main>;
}

export type Me = { id: string; name: string; email: string; phone: string; is_admin: boolean; is_cleaner?: boolean; cleaning_only?: boolean; maintenance_only?: boolean; own_jobs_only?: boolean; account_id: string; account_name: string; is_owner: boolean; links?: string[] };
export type Account = {
  id: string; name: string; isOwner: boolean; status: string; usable: boolean; trialEndsAt: string | null; periodEndsAt: string | null;
  cancelAt: string | null; hasSubscription: boolean; listings: number; homes?: number; extras?: number; dups?: number; rooms?: number; paidHomes?: number; paidRooms?: number; paidDups?: number; pricePence: number; roomPence?: number; billingInterval?: "month" | "year"; plan: string | null; billingReady: boolean;
  textAlertsOnly: boolean; address: string | null;
};
export type Services = { ai: boolean; alerts: boolean; repull?: boolean; videos?: boolean; inbox?: boolean; whatsapp?: boolean };
type MeResp = { me: Me | null; needsSetup: boolean; setupNeedsCode: boolean; account?: Account; wrongAddress?: string | null; services?: Services };

/** Shows sign-in (or first-run setup) until a team member is signed in, then renders the page. */
export default function StaffGate({ children }: { children: (me: Me, services: Services, account: Account, refresh: () => void) => React.ReactNode }) {
  const path = usePathname();
  const [state, setState] = useState<MeResp | null>(null);
  const [err, setErr] = useState("");
  // A brief server hiccup (503) is tried again quietly before anything is shown.
  const refresh = useCallback(async () => {
    for (let i = 0; ; i++) {
      try { setState(await api<MeResp>("/api/staff/me")); setErr(""); return; }
      catch (e) {
        if ((e as { status?: number }).status === 503 && i < 2) { await new Promise((r) => setTimeout(r, 1500 * (i + 1))); continue; }
        if ((e as { status?: number }).status === 503) reportError((e as Error).message, 503, "/api/staff/me");
        setErr((e as Error).message); return;
      }
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  // Cleaning-only logins (e.g. a cleaning company) can only be in the Cleaning Portal.
  const lockedOut = !!state?.me?.cleaning_only && path !== "/cleaning" && !path.startsWith("/cleaning/") && path !== "/notifications";
  useEffect(() => { if (lockedOut) window.location.replace("/cleaning"); }, [lockedOut]);
  // Maintenance-only logins (a handyman or maintenance company) can only use Maintenance.
  const maintOut = !!state?.me?.maintenance_only && !["/staff", "/staff/account", "/notifications"].includes(path);
  useEffect(() => { if (maintOut) window.location.replace("/staff"); }, [maintOut]);
  // Cleaners (who aren't admins) start in the Cleaning Portal.
  useEffect(() => { if (state?.me && (path === "/staff" || path === "/home") && state.me.is_cleaner && !state.me.is_admin) window.location.replace("/cleaning"); }, [state, path]);
  // Everyone who runs homes (hosts, their team and the TrustiHost owner) starts on Home straight after signing in.
  const [justSignedIn, setJustSignedIn] = useState(false);
  useEffect(() => {
    const me = state?.me;
    if (justSignedIn && me && path === "/staff" && !me.cleaning_only && !me.maintenance_only && !(me.is_cleaner && !me.is_admin)) window.location.replace("/home");
  }, [justSignedIn, state, path]);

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
  const native = useNativeApp();
  const toApp = !!state && !state.me && !state.needsSetup && isAppMode();
  useEffect(() => { if (toApp) window.location.replace(`/app?next=${encodeURIComponent(path)}`); }, [toApp, path]);

  const signOut = async () => { await api("/api/staff/logout", { method: "POST" }).catch(() => {}); refresh(); };

  if (err) return <><Header /><main className="wrap"><div className="col"><p className="callout">{err}</p></div></main></>;
  if (!state) return <><Header /><main className="wrap"><div className="col"><Loader /></div></main></>;
  if (toApp) return <main className="ap"><p className="ap-wait">Opening…</p></main>;
  if (switching) return <><Header /><main className="wrap"><div className="col"><p className="muted">Opening…</p></div></main></>;
  if (lockedOut) return <><Header /><main className="wrap"><div className="col"><p className="muted">Opening your cleans…</p></div></main></>;
  if (state.me && state.services && state.account) {
    if (state.wrongAddress) return <><Header staff={state.me} onSignOut={signOut} /><main className="wrap"><div className="col"><section className="panel">
      <h1>This is {state.wrongAddress}&apos;s portal</h1>
      <p className="muted">You&apos;re signed in to {state.me.account_name}. Go to your own address to see your listings and jobs.</p>
      {state.account.address ? <a className="btn primary big" href={`${state.account.address}/home`}>Go to {state.account.address.replace("https://", "")}</a> : null}
      <button className="btn" onClick={signOut}>Sign out</button></section></div></main></>;
    // No portal at all until the payment has gone through: just the pay screen.
    if (!state.account.usable) return <PayGate me={state.me} account={state.account} refresh={refresh} signOut={signOut} />;
    // A feature that isn't in the host's package shows what it does and how to get it, instead of the feature.
    const gated = !state.me.is_owner && !state.me.cleaning_only && !state.me.maintenance_only ? pagePortal(path) : null;
    const locked = gated && !allowed(state.account.plan, gated) ? gated : null;
    return <AppShell me={state.me} account={state.account} services={state.services} onSignOut={signOut}>
      <Fragment key={state.me.id}>{locked ? <Locked k={locked} admin={state.me.is_admin} plan={state.account.plan} /> : children(state.me, state.services, state.account, refresh)}</Fragment></AppShell>;
  }
  return <AuthShell alt={state.needsSetup || native ? undefined : { href: "/signup", text: "New to TrustiHost?", cta: "Create an account" }}>
    {state.needsSetup ? <Setup needsCode={state.setupNeedsCode} done={refresh} /> : <Login done={() => { setJustSignedIn(true); refresh(); }} />}
  </AuthShell>;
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
      <div className="field"><div className="au-pwrow"><label htmlFor="pw">Password</label><a className="au-forgot" href={`/reset-password${email ? `?email=${encodeURIComponent(email)}` : ""}`}>Forgot password?</a></div><input id="pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus={welcome} /></div>
      {err && <p className="callout">{err}</p>}
      <button className="btn primary big" disabled={busy || !email || !pw}>{busy ? "Signing in…" : "Sign in"}</button>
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

/** Set-up gaps on the server. Only the owner sees these: hosts can't fix them and shouldn't see the back end. */
export function ServiceWarnings({ services, owner }: { services: Services; owner?: boolean }) {
  if (!owner) return null;
  const missing = [
    !services.ai && "AI troubleshooting and translation are off: add ANTHROPIC_API_KEY in Vercel → Settings → Environment Variables, then redeploy.",
    services.videos === false && "Guests can only send photos, not videos: connect a Vercel Blob store.",
  ].filter(Boolean) as string[];
  if (!missing.length) return null;
  return <div className="banner">{missing.join(" ")}</div>;
}
