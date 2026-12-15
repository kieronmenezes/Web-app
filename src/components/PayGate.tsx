"use client";
import { useEffect, useRef, useState } from "react";
import AuthShell from "./AuthShell";
import PaymentForm, { PayBadges } from "./PaymentForm";
import { api } from "./client";
import ListingPicker, { type Counts } from "./ListingPicker";
import type { Account, Me } from "./StaffGate";
import { useNativeApp } from "./app-mode";
import DeleteAccount from "./DeleteAccount";
import { PLANS, planByKey, billTotal, ANNUAL_SAVING_PCT, gbp, type Interval } from "@/lib/plans";

/**
 * Shown instead of the portal until the host's payment has gone through.
 * No menu, no listings, nothing else: choose a package, pay, and the portal opens once Stripe confirms the payment.
 */
export default function PayGate({ me, account, refresh, signOut }: { me: Me; account: Account; refresh: () => void; signOut: () => void }) {
  const ended = account.hasSubscription && ["canceled", "unpaid", "incomplete_expired", "paused"].includes(account.status);
  const [plan, setPlan] = useState(account.plan ?? "pro");
  const [billing, setBilling] = useState<Interval>(account.billingInterval === "year" ? "year" : "month");
  const [pay, setPay] = useState<{ clientSecret: string; publishableKey: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [checking, setChecking] = useState(false);
  const ran = useRef(false);
  const live: Counts = { homes: account.homes ?? account.listings, rooms: account.rooms ?? 0, dups: account.dups ?? 0 };
  const [counts, setCounts] = useState<Counts>({ homes: Math.max(1, account.paidHomes ?? 0, live.homes), rooms: Math.max(account.paidRooms ?? 0, live.rooms), dups: Math.max(account.paidDups ?? 0, live.dups) });
  const chosen = planByKey(plan) ?? PLANS[1];
  const total = billTotal(chosen.pence, billing, Math.max(counts.homes, live.homes), Math.max(counts.dups, live.dups), Math.max(counts.rooms, live.rooms), chosen.roomPence);
  const canPay = me.is_admin && !me.cleaning_only;
  const native = useNativeApp();

  // Back from Stripe: confirm the payment. The portal opens only once Stripe says it has gone through.
  useEffect(() => {
    if (ran.current) return; ran.current = true;
    const sid = new URLSearchParams(location.search).get("session_id");
    if (!sid) return;
    setChecking(true);
    api("/api/staff/billing/complete", { body: { sessionId: sid } })
      .then(() => { history.replaceState(null, "", location.pathname); refresh(); })
      .catch((e) => setErr((e as Error).message))
      .finally(() => setTimeout(() => setChecking(false), 1500));
  }, [refresh]);

  async function choose(k: string, b: Interval) {
    setPlan(k); setBilling(b); setErr("");
    try { await api("/api/staff/billing/plan", { body: { plan: k, billing: b } }); } catch (e) { setErr((e as Error).message); }
  }
  async function start() {
    setBusy("Loading secure payment…"); setErr("");
    try {
      await api("/api/staff/billing/plan", { body: { plan, billing } }).catch(() => undefined);
      await api("/api/staff/billing/listings", { body: counts });
      const r = await api<{ clientSecret?: string; publishableKey?: string; url?: string }>("/api/staff/billing/checkout", { body: { embedded: true } });
      if (r.clientSecret && r.publishableKey) setPay({ clientSecret: r.clientSecret, publishableKey: r.publishableKey });
      else if (r.url) { window.location.href = r.url; return; }
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  if (native && !checking) return (
    <AuthShell>
      <h1>Your account isn&apos;t active yet</h1>
      <p className="muted">{ended ? "Your TrustiHost subscription has ended." : "Your TrustiHost account hasn't been set up yet."} Subscriptions can&apos;t be started or changed in this app. Sign in to TrustiHost in a web browser to set it up, then come back here.</p>
      <button className="btn" onClick={refresh}>I&apos;ve done it, check again</button>
      <button className="btn" onClick={signOut}>Sign out</button>
      <DeleteAccount />
    </AuthShell>
  );
  return (
    <AuthShell pitch={false} foot="Payments are handled securely by Stripe · TrustiHost never sees your card">
      <div className="au-intro">
        <span className="label">{account.name}</span>
        <h1>{checking ? "Confirming your payment…" : ended ? "Your subscription has ended" : "Pay to open your portal"}</h1>
        <p className="muted">{checking ? "This takes a few seconds. Your portal opens as soon as Stripe confirms the payment."
          : ended ? "Pay to switch everything back on. Nothing has been deleted."
          : "Your TrustiHost portal opens as soon as your payment has gone through."}</p>
      </div>
      {!checking && (canPay ? (
        <section className="panel pg">
          {!pay && <>
            <div className="field"><span className="flabel">Package</span>
              <div className="seg" role="group" aria-label="Package">
                {PLANS.filter((p) => p.buyable).map((p) => <button key={p.key} type="button" aria-pressed={plan === p.key} onClick={() => choose(p.key, billing)}>{p.name}</button>)}
              </div>
              <div className="seg" role="group" aria-label="Billing">
                <button type="button" aria-pressed={billing === "month"} onClick={() => choose(plan, "month")}>Monthly</button>
                <button type="button" aria-pressed={billing === "year"} onClick={() => choose(plan, "year")}>Yearly · save {ANNUAL_SAVING_PCT}%</button>
              </div>
            </div>
            <div className="field"><span className="flabel">How many listings?</span>
              <ListingPicker value={counts} onChange={setCounts} packagePence={chosen.pence} roomPence={chosen.roomPence} billing={billing} live={live} /></div>
            <button className="btn primary big" disabled={!!busy || !account.billingReady} onClick={start}>{busy || `Pay ${gbp(total)} now`}</button>
            {!account.billingReady && <p className="callout">Payments aren&apos;t switched on yet. Please contact TrustiHost.</p>}
            <PayBadges />
          </>}
          {pay && <PaymentForm clientSecret={pay.clientSecret} publishableKey={pay.publishableKey} />}
          {err && <p className="callout">{err}</p>}
        </section>
      ) : <p className="callout">Your team&apos;s TrustiHost subscription needs paying before the portal opens. Ask an admin on your team to pay.</p>)}
      {err && checking === false && !canPay && <p className="callout">{err}</p>}
      <button className="linkish small pg-out" onClick={signOut}>Sign out</button>
    </AuthShell>
  );
}
