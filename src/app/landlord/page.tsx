"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/components/client";
import { CHANNEL, cash, dayLabel, monthLabel } from "@/components/StatementPaper";
import { LANDLORD_FOOT, LANDLORD_PITCH, LandlordNav, Top, type Me, type Stay } from "./shared";
import AuthShell from "@/components/AuthShell";

type Data = { me: Me | null; homes?: { id: string; name: string; city: string }[]; stays?: Stay[] };
type Sts = { current: { month: string; gross: number; fee: number; net: number; stays: number; currency: string }; statements: { month: string; gross: number; fee: number; net: number; stays: number; currency: string; sent_at: string }[] };

export default function LandlordHome() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const load = () => api<Data>("/api/landlord/me").then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!d) return <main className="ll-page">{err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>}</main>;
  if (!d.me) return <SignIn onDone={load} />;
  return <Home d={d as Required<Data> & { me: Me }} />;
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState(""); const [pw, setPw] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <AuthShell pitch={LANDLORD_PITCH} foot={LANDLORD_FOOT}>
      <form className="panel" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(""); try { await api("/api/landlord/login", { body: { email, password: pw } }); onDone(); } catch (x) { setErr((x as Error).message); setBusy(false); } }}>
        <span className="label">Landlord Portal</span>
        <h1>Sign in</h1>
        <p className="muted">See who&apos;s staying at your home, what each stay paid, and your monthly statements.</p>
        <div className="field"><label htmlFor="ll-e">Email</label><input id="ll-e" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="field"><div className="au-pwrow"><label htmlFor="ll-p">Password</label><a className="au-forgot" href={`/reset-password?for=landlord${email ? `&email=${encodeURIComponent(email)}` : ""}`}>Forgot password?</a></div><input id="ll-p" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        {err && <p className="callout" role="alert">{err}</p>}
        <button className="btn primary big" disabled={busy || !email || !pw}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="muted small">Not set up a password yet? Ask your property manager to send you a welcome link.</p>
        <a className="au-switch" href="/staff"><span><b>Host or team member?</b><small>Sign in to TrustiHost</small></span><i aria-hidden="true">→</i></a>
      </form>
    </AuthShell>
  );
}

function Home({ d }: { d: { me: Me; homes: { id: string; name: string; city: string }[]; stays: Stay[] } }) {
  const [sts, setSts] = useState<Sts | null>(null);
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [ins, setIns] = useState<{ year: number; totals: { net: number; stays: number }; previous: { months: { net: number }[] }; months: unknown[] } | null>(null);
  useEffect(() => {
    api<Sts>("/api/landlord/statements").then(setSts).catch(() => {});
    api<NonNullable<typeof ins>>("/api/landlord/insights").then(setIns).catch(() => {});
  }, []);
  const now = d.stays.filter((s) => s.when === "now");
  const list = tab === "upcoming" ? d.stays.filter((s) => s.when === "upcoming") : d.stays.filter((s) => s.when === "past").reverse();
  const c = d.me.currency;
  return (
    <main className="ll-page">
      <Top me={d.me} />
      {(d.me.see_cleaning || d.me.see_maintenance) && <LandlordNav me={d.me} at="/landlord" />}
      <div className="ll-hero">
        <span className="ll-hero-homes">{d.homes.map((h) => h.name).join(" · ") || "No homes linked yet"}</span>
        <h1>Hello, {d.me.name.split(" ")[0]} 👋</h1>
        <p>{now.length ? `${now.length} stay${now.length === 1 ? "" : "s"} in progress right now.` : "Here's how your home is doing."}</p>
        {sts && <div className="ll-hero-stats" role="group" aria-label={`${monthLabel(sts.current.month)} so far`}>
          <div className="ll-hs main"><span>Your share in {monthLabel(sts.current.month).split(" ")[0]}</span><b>{cash(sts.current.net, c)}</b></div>
          <div className="ll-hs"><span>Guests paid</span><b>{cash(sts.current.gross, c)}</b></div>
          <div className="ll-hs"><span>Our fee ({d.me.fee_percent}%)</span><b>{cash(sts.current.fee, c)}</b></div>
        </div>}
      </div>

      {ins && <Link href="/landlord/insights" className="ios-card ll-ins-card">
        <span className="grow"><span className="label">Insights</span>
          <b className="big">{cash(ins.totals.net, c)}</b>
          <span className="muted small">Your share in {ins.year} so far, from {ins.totals.stays} stay{ins.totals.stays === 1 ? "" : "s"}. See every month and compare with last year.</span></span>
        <span aria-hidden="true">›</span>
      </Link>}

      <section className="ios-card ll-sec ll-sec-now">
        <h3><span className="ll-ico" aria-hidden="true">🏡</span>Staying now</h3>
        {now.length === 0 ? <p className="muted small">Nobody is staying at the moment.</p> : <div className="ios-group">{now.map((s) => <StayRow key={s.id} s={s} c={c} pct={d.me.fee_percent} now />)}</div>}
      </section>

      <section className="ios-card ll-sec ll-sec-stays">
        <div className="cl-topline"><h3><span className="ll-ico" aria-hidden="true">{tab === "upcoming" ? "📅" : "🧳"}</span>{tab === "upcoming" ? "Coming up" : "Recent stays"}</h3>
          <div className="ios-seg" role="group" aria-label="Show"><button aria-pressed={tab === "upcoming"} onClick={() => setTab("upcoming")}>Coming up</button><button aria-pressed={tab === "past"} onClick={() => setTab("past")}>Recent</button></div></div>
        {list.length === 0 ? <p className="muted small">{tab === "upcoming" ? "No bookings coming up yet." : "No stays in the last few months."}</p>
          : <div className="ios-group">{list.slice(0, 60).map((s) => <StayRow key={s.id} s={s} c={c} pct={d.me.fee_percent} />)}</div>}
      </section>

      <section className="ios-card ll-sec ll-sec-money">
        <h3><span className="ll-ico" aria-hidden="true">📄</span>Monthly statements</h3>
        <p className="muted small">Your statement arrives at the start of each month. It shows every guest, what they paid, our {d.me.fee_percent}% fee and your share.</p>
        <div className="ios-group">
          {sts && <Link href={`/landlord/statements/${sts.current.month}`} className="ios-cell ll-month"><span className="grow"><b>{monthLabel(sts.current.month)} so far</b><span className="muted small">{sts.current.stays} stay{sts.current.stays === 1 ? "" : "s"} · not final yet</span></span><b>{cash(sts.current.net, c)}</b><span aria-hidden="true">›</span></Link>}
          {sts?.statements.map((x) => <Link key={x.month} href={`/landlord/statements/${x.month}`} className="ios-cell ll-month"><span className="grow"><b>{monthLabel(x.month)}</b><span className="muted small">{x.stays} stay{x.stays === 1 ? "" : "s"} · guests paid {cash(x.gross, x.currency)}</span></span><b>{cash(x.net, x.currency)}</b><span aria-hidden="true">›</span></Link>)}
        </div>
        {sts && !sts.statements.length && <p className="muted small">Your first statement will appear here at the start of next month.</p>}
      </section>
    </main>
  );
}

function StayRow({ s, c, pct, now }: { s: Stay; c: string; pct: number; now?: boolean }) {
  return (
    <div className="ios-cell ll-stay">
      <span className="cl-date"><small>{new Date(s.check_in + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}</small>{Number(s.check_in.slice(8))}</span>
      <span className="grow"><b>{s.guest}{s.guests ? <span className="muted small"> · {s.guests} guest{s.guests === 1 ? "" : "s"}</span> : null}</b>
        <span className="muted small">{s.property} · {dayLabel(s.check_in)} – {dayLabel(s.check_out)} · {s.nights} night{s.nights === 1 ? "" : "s"}{CHANNEL[s.channel] ? ` · ${CHANNEL[s.channel]}` : ""}</span></span>
      {now && <span className="ios-pill ll-now">Staying now</span>}
      {s.monthly ? <span className="ll-amt"><b>{cash(s.monthly, c)} a month</b><span className="muted small">Your share {cash(s.monthly - Math.round((s.monthly * pct) / 100), c)} a month</span></span>
        : <span className="ll-amt"><b>{s.amount === null ? "Price to come" : cash(s.amount, c)}</b>{s.amount !== null && <span className="muted small">Your share {cash(s.amount - Math.round((s.amount * pct) / 100), c)}</span>}</span>}
    </div>
  );
}
