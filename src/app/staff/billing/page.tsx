"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate, { type Account, type Me } from "@/components/StaffGate";
import { api } from "@/components/client";
import PaymentForm, { PayBadges } from "@/components/PaymentForm";
import { PLANS, planByKey } from "@/lib/plans";

export default function BillingPage() {
  return <StaffGate>{(me, _s, account, refresh) => <main className="wrap"><div className="col"><Suspense><Billing me={me} account={account} refresh={refresh} /></Suspense></div></main>}</StaffGate>;
}

const gbp = (pence: number) => `£${(pence / 100).toFixed(2)}`;
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "");
const STATUS: Record<string, string> = {
  trialing: "Free trial", active: "Active", past_due: "Payment overdue", canceled: "Cancelled", unpaid: "Unpaid",
  incomplete: "Not started", incomplete_expired: "Not started", paused: "Paused",
};

function Billing({ me, account, refresh }: { me: Me; account: Account; refresh: () => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const done = useRef(false);
  const [pay, setPay] = useState<{ clientSecret: string; publishableKey: string } | null>(null);

  useEffect(() => {
    const sessionId = params.get("session_id");
    if (sessionId && !done.current) {
      done.current = true; setBusy(true);
      api("/api/staff/billing/complete", { body: { sessionId } })
        .then(() => { setMsg("You're all set. Your free trial has started."); refresh(); router.replace("/staff/billing"); })
        .catch((e) => setErr((e as Error).message)).finally(() => setBusy(false));
    }
    if (params.get("cancelled")) setMsg("Checkout was cancelled. Nothing was charged.");
  }, [params, refresh, router]);

  /** Shows Stripe's payment form on this page (Apple Pay, Google Pay or card), or goes to Stripe's page if that isn't available. */
  async function startTrial() {
    setBusy(true); setErr("");
    try {
      const r = await api<{ clientSecret?: string; publishableKey?: string; url?: string }>("/api/staff/billing/checkout", { body: { embedded: true } });
      if (r.clientSecret && r.publishableKey) { setPay({ clientSecret: r.clientSecret, publishableKey: r.publishableKey }); setBusy(false); }
      else if (r.url) window.location.href = r.url;
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  async function go(path: string) {
    setBusy(true); setErr("");
    try { const r = await api<{ url: string }>(path, { method: "POST" }); window.location.href = r.url; }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  if (account.isOwner) return <section className="panel"><h1>Billing</h1><p className="muted">This is the TrustiHost account, so it isn&apos;t billed.</p></section>;

  if (account.status === "free") return (<>
    <div className="field" style={{ gap: 4 }}><span className="label">{account.name}</span><h1>Billing</h1></div>
    <section className="panel">
      <div className="row"><h3 className="grow">Your plan</h3><span className="pill s-fixed">Free</span></div>
      <dl className="facts">
        <dt>Package</dt><dd>{planByKey(account.plan)?.name ?? "Free"}</dd>
        <dt>Listings</dt><dd>{account.listings} shown to guests</dd>
        <dt>Cost</dt><dd><b>Free</b>. No card needed and nothing is charged.</dd>
      </dl>
      <p className="muted small">You joined while TrustiHost is free. We&apos;ll let you know well in advance before anything changes.</p>
    </section>
  </>);

  const billable = Math.max(1, account.listings);
  const monthly = billable * account.pricePence;
  const running = account.usable && account.hasSubscription;

  return (<>
    <div className="field" style={{ gap: 4 }}><span className="label">{account.name}</span><h1>Billing</h1></div>
    {msg && <p className="callout ok">{msg}</p>}
    {err && <p className="callout">{err}</p>}
    <section className="panel">
      <div className="row"><h3 className="grow">Your plan</h3><span className={`pill ${running ? "s-fixed" : "s-escalated"}`}>{STATUS[account.status] ?? account.status}</span></div>
      <dl className="facts">
        <dt>Package</dt><dd>{planByKey(account.plan)?.name ?? "Launch plan"}</dd>
        <dt>Billing</dt><dd>{account.billingInterval === "year" ? "Yearly" : "Monthly, no commitment"}</dd>
        <dt>Price</dt><dd>{gbp(account.pricePence)} per listing per {account.billingInterval === "year" ? "year" : "month"}</dd>
        <dt>Listings</dt><dd>{account.listings} shown to guests{account.listings === 0 ? " (minimum 1 is billed)" : ""}</dd>
        <dt>{account.billingInterval === "year" ? "Yearly total" : "Monthly total"}</dt><dd><b>{gbp(monthly)}</b></dd>
        {account.status === "trialing" && account.trialEndsAt && <><dt>Free until</dt><dd>{day(account.trialEndsAt)}. Your first payment is taken then.</dd></>}
        {account.status === "active" && account.periodEndsAt && <><dt>Next payment</dt><dd>{day(account.periodEndsAt)}</dd></>}
        {account.cancelAt && <><dt>Ends on</dt><dd>{day(account.cancelAt)} (cancelled; you can undo this in Manage billing)</dd></>}
      </dl>
      {me.is_admin && account.billingReady && <PlanSwitch current={account.plan} onDone={refresh} />}
      <p className="muted small">The bill follows the number of listings shown to guests. Hide a listing on the Properties page to stop paying for it; adding listings raises the bill from the next payment, part-month adjusted.</p>
      {!me.is_admin ? <p className="callout">Only an admin can change billing.</p>
        : !account.billingReady ? <p className="callout">Payments aren&apos;t set up on this site yet.</p>
        : running ? <button className="btn" disabled={busy} onClick={() => go("/api/staff/billing/portal")}>Manage billing (card, invoices, cancel)</button>
        : pay ? <><div className="row" style={{ justifyContent: "space-between" }}><b>Pay with</b><PayBadges /></div><PaymentForm clientSecret={pay.clientSecret} publishableKey={pay.publishableKey} /></>
        : <button className="btn primary big" disabled={busy} onClick={startTrial}>
            {busy ? "Loading secure payment…" : account.status === "incomplete" || !account.hasSubscription ? "Add payment method and start 30-day free trial" : "Restart subscription"}
          </button>}
      {!running && account.hasSubscription && me.is_admin && <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => go("/api/staff/billing/portal")}>View past invoices</button>}
      <p className="muted small">Pay with Apple Pay, Google Pay or a debit or credit card. Payments are handled securely by Stripe; TrustiHost never sees your card details.</p>
    </section>
    {account.textAlertsOnly && <p className="muted small">Your plan includes text-message alerts to your team for every new report.</p>}
  </>);
}

function PlanSwitch({ current, onDone }: { current: string | null; onDone: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const options = PLANS.filter((p) => p.buyable && p.key !== current);
  if (!options.length) return null;
  return (
    <div className="field" style={{ gap: 6 }}>
      {options.map((p) => (
        <button key={p.key} className="btn small" style={{ alignSelf: "flex-start" }} disabled={!!busy} onClick={async () => {
          setBusy(p.key); setErr("");
          try { await api("/api/staff/billing/plan", { body: { plan: p.key } }); onDone(); }
          catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
        }}>{busy === p.key ? "Switching…" : `Switch to ${p.name}`}</button>
      ))}
      <span className="muted small">Switching takes effect straight away; the part-month difference is added to or taken off your next bill.</span>
      {err && <p className="callout">{err}</p>}
    </div>
  );
}
