"use client";
import { confirmBox } from "@/lib/dialog";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate, { type Account, type Me } from "@/components/StaffGate";
import { api } from "@/components/client";
import PaymentForm, { PayBadges } from "@/components/PaymentForm";
import { PLANS, planByKey, periodPence, billTotal, extrasText, DUPLICATE_PENCE, roomPence, ROOM_QUOTE_OVER, QUOTE_EMAIL, ANNUAL_SAVING_PCT, type Interval } from "@/lib/plans";
import { PORTALS } from "@/lib/portals";
import ListingPicker, { type Counts } from "@/components/ListingPicker";
import { useNativeApp } from "@/components/app-mode";

export default function BillingPage() {
  const native = useNativeApp();
  return <StaffGate>{(me, _s, account, refresh) => <main className="wrap"><div className="col">{native
    ? <section className="panel"><h1>Billing</h1><p className="muted">Your TrustiHost subscription can&apos;t be changed in this app. To change your package, listings or card, sign in to TrustiHost in a web browser.</p></section>
    : <Suspense><Billing me={me} account={account} refresh={refresh} /></Suspense>}</div></main>}</StaffGate>;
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
        .then(() => { setMsg("Payment received. You're all set."); refresh(); router.replace("/staff/billing"); })
        .catch((e) => setErr((e as Error).message)).finally(() => setBusy(false));
    }
    if (params.get("cancelled")) setMsg("Checkout was cancelled. Nothing was charged.");
  }, [params, refresh, router]);

  // Straight after sign-up: open the card form without another click.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (params.get("start") !== "1" || autoStarted.current || account.isOwner || !me.is_admin || !account.billingReady) return;
    if (account.status === "free" || (account.usable && account.hasSubscription)) return;
    autoStarted.current = true;
    startTrial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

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
      <p className="muted small">You joined while TrustiHost is free. Choose a package and pay by card to keep everything running.</p>
      {me.is_admin && account.billingReady && (pay
        ? <><div className="row" style={{ justifyContent: "space-between" }}><b>Pay with</b><PayBadges /></div><PaymentForm clientSecret={pay.clientSecret} publishableKey={pay.publishableKey} /></>
        : <button className="btn primary big" disabled={busy} onClick={startTrial}>{busy ? "Loading secure payment…" : "Pay by card"}</button>)}
      {err && <p className="callout">{err}</p>}
    </section>
    {me.is_admin && <Packages account={account} free onDone={refresh} />}
  </>);

  const homes = Math.max(account.homes ?? account.listings, account.paidHomes ?? 0), dups = Math.max(account.dups ?? 0, account.paidDups ?? 0), rooms = Math.max(account.rooms ?? 0, account.paidRooms ?? 0);
  const iv: Interval = account.billingInterval === "year" ? "year" : "month";
  const monthly = Math.max(1, homes) * account.pricePence + periodPence(DUPLICATE_PENCE, iv) * dups + periodPence(account.roomPence ?? roomPence(account.plan), iv) * rooms;
  const running = account.usable && account.hasSubscription;

  return (<>
    <div className="field" style={{ gap: 4 }}><span className="label">{account.name}</span><h1>Billing</h1></div>
    {msg && <p className="callout ok">{msg}</p>}
    {err && <p className="callout">{err}</p>}
    {me.is_admin && !pay && <Packages account={account} running={running} onDone={refresh} />}
    {me.is_admin && !pay && <PayingFor account={account} running={running} onDone={refresh} />}
    <section className="panel">
      <div className="row"><h3 className="grow">Your plan</h3><span className={`pill ${running ? "s-fixed" : "s-escalated"}`}>{STATUS[account.status] ?? account.status}</span></div>
      <dl className="facts">
        <dt>Package</dt><dd>{planByKey(account.plan)?.name ?? "Launch plan"}</dd>
        <dt>Billing</dt><dd>{account.billingInterval === "year" ? "Yearly" : "Monthly, no commitment"}</dd>
        <dt>Price</dt><dd>{gbp(account.pricePence)} per listing per {account.billingInterval === "year" ? "year" : "month"}</dd>
        <dt>Listings</dt><dd>{account.listings} shown to guests</dd>
        <dt>Paying for</dt><dd>{Math.max(1, homes)} propert{Math.max(1, homes) === 1 ? "y" : "ies"} at the package price{dups + rooms > 0 ? `, plus ${extrasText(dups, rooms, iv, account.roomPence ?? roomPence(account.plan))}` : ""}</dd>
        <dt>{account.billingInterval === "year" ? "Yearly total" : "Monthly total"}</dt><dd><b>{gbp(monthly)}</b></dd>
        {account.status === "trialing" && account.trialEndsAt && <><dt>Free until</dt><dd>{day(account.trialEndsAt)}. Your first payment is taken then.</dd></>}
        {account.status === "active" && account.periodEndsAt && <><dt>Next payment</dt><dd>{day(account.periodEndsAt)}</dd></>}
        {account.cancelAt && <><dt>Ends on</dt><dd>{day(account.cancelAt)} (cancelled; you can undo this in Manage billing)</dd></>}
      </dl>
      {rooms > ROOM_QUOTE_OVER && <p className="callout ok">You have {rooms} rooms. Over {ROOM_QUOTE_OVER}, we can offer better room pricing: <a href={`mailto:${QUOTE_EMAIL}?subject=${encodeURIComponent(`Room pricing quote: ${account.name} (${rooms} rooms)`)}`}>email us for a quote</a>.</p>}
      <p className="muted small">The bill follows the listings shown to guests. The first listing of each home pays the package price; each duplicate listing of the same home (grouped in Best Bookings) is {gbp(DUPLICATE_PENCE)} a month. Rooms let separately cost the same as a property on Starter and Pro, and {gbp(roomPence("complete"))} a room on Complete (the building itself isn't charged){rooms > 0 && account.roomPence && account.roomPence !== roomPence(account.plan) ? <>. You keep your earlier room price of {gbp(account.roomPence)}</> : null}. Duplicates and rooms are checked automatically (same nights booked, postcode, map position, bedrooms and listing type). If they turn out to be separate homes, they&apos;re billed as separate homes and the difference can be charged back to when they were grouped. Hide a listing on the Listings page to stop paying for it; changes are part-month adjusted.</p>
      {!me.is_admin ? <p className="callout">Only an admin can change billing.</p>
        : !account.billingReady ? <p className="callout">Payments aren&apos;t set up on this site yet.</p>
        : running ? <button className="btn" disabled={busy} onClick={() => go("/api/staff/billing/portal")}>Manage billing (card, invoices, cancel)</button>
        : pay ? <><div className="row" style={{ justifyContent: "space-between" }}><b>Pay with</b><PayBadges /></div><PaymentForm clientSecret={pay.clientSecret} publishableKey={pay.publishableKey} /></>
        : <button className="btn primary big" disabled={busy} onClick={startTrial}>
            {busy ? "Loading secure payment…" : account.status === "incomplete" || !account.hasSubscription ? `Pay now · ${planByKey(account.plan)?.name ?? "Pro"}` : "Restart subscription"}
          </button>}
      {!running && account.hasSubscription && me.is_admin && <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => go("/api/staff/billing/portal")}>View past invoices</button>}
      <p className="muted small">Pay with Apple Pay, Google Pay or a debit or credit card. Payments are handled securely by Stripe; TrustiHost never sees your card details.</p>
    </section>
    {account.textAlertsOnly && <p className="muted small">Your plan includes text-message alerts to your team for every new report.</p>}
  </>);
}

/** Choose a package: each card shows the price per listing and the total for this host's listings. */
function Packages({ account, running, free, onDone }: { account: Account; running?: boolean; free?: boolean; onDone: () => void }) {
  const [billing, setBilling] = useState<Interval>(account.billingInterval === "year" ? "year" : "month");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const homes = Math.max(1, account.homes ?? account.listings, account.paidHomes ?? 0), dups = Math.max(account.dups ?? 0, account.paidDups ?? 0), rooms = Math.max(account.rooms ?? 0, account.paidRooms ?? 0);
  const current = account.plan ?? "pro";
  const sameInterval = billing === (account.billingInterval === "year" ? "year" : "month");
  async function choose(key: string) {
    const p = planByKey(key)!;
    if (running && !(await confirmBox(`Switch to ${p.name}? It takes effect straight away; the part-month difference is added to or taken off your next bill.`))) return;
    setBusy(key); setErr("");
    try { await api("/api/staff/billing/plan", { body: { plan: key, billing } }); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  return (
    <section className="panel pk">
      <div className="row" style={{ justifyContent: "space-between", gap: 10 }}>
        <div><h3 style={{ margin: 0 }}>{free ? "Your package" : running ? "Change package" : "Choose your package"}</h3>
          <p className="muted small" style={{ margin: "4px 0 0" }}>{free ? "Decides which tools your team sees. You're not charged while your account is free." : `Priced per home. Rooms let separately are ${PLANS.filter((p) => p.buyable).map((p) => `${gbp(p.roomPence)} on ${p.name}`).join(", ")}; duplicate listings ${gbp(DUPLICATE_PENCE)}. You have ${homes} home${homes === 1 ? "" : "s"}${dups + rooms ? `, ${dups} duplicate${dups === 1 ? "" : "s"} and ${rooms} room${rooms === 1 ? "" : "s"}` : ""}.`}</p></div>
        {!running && <div className="seg" role="group" aria-label="Billing">
          <button type="button" aria-pressed={billing === "month"} onClick={() => setBilling("month")}>Monthly</button>
          <button type="button" aria-pressed={billing === "year"} onClick={() => setBilling("year")}>Yearly · save {ANNUAL_SAVING_PCT}%</button>
        </div>}
      </div>
      <div className="pk-grid">
        {PLANS.filter((p) => p.buyable).map((p) => {
          const on = p.key === current && sameInterval;
          const each = periodPence(p.pence, billing);
          return (
            <div key={p.key} className={`pk-card${on ? " on" : ""}${p.key === "pro" ? " pop" : ""}`}>
              {p.key === "pro" && <span className="pk-flag">Most popular</span>}
              <b className="pk-name">{p.name}</b>
              <span className="pk-tag">{p.tagline}</span>
              <span className="pk-price"><b>{gbp(each)}</b> per listing / {billing === "year" ? "year" : "month"}</span>
              <span className="pk-tag">{p.roomPence < p.pence ? `+ ${gbp(periodPence(p.roomPence, billing))} per room` : "Rooms same price as a property"} · {gbp(periodPence(DUPLICATE_PENCE, billing))} per duplicate</span>
              {!free && <span className="pk-total">{homes} × {gbp(each)}{dups + rooms ? ` + ${extrasText(dups, rooms, billing, p.roomPence)}` : ""} = <b>{gbp(billTotal(p.pence, billing, homes, dups, rooms, p.roomPence))}</b> {billing === "year" ? "a year" : "a month"}</span>}
              <ul>{p.portals.map((k) => <li key={k}>{PORTALS.find((x) => x.key === k)?.name ?? k}</li>)}{p.extras.slice(0, 3).map((e) => <li key={e}>{e}</li>)}</ul>
              {on ? <span className="pk-cur">✓ Your package</span>
                : <button className="btn primary" disabled={!!busy} onClick={() => choose(p.key)}>{busy === p.key ? "Saving…" : p.key === current ? `Switch to ${billing === "year" ? "yearly" : "monthly"}` : `Choose ${p.name}`}</button>}
            </div>
          );
        })}
      </div>
      {running && <p className="muted small">To switch between monthly and yearly, use Manage billing below or contact TrustiHost.</p>}
      {err && <p className="callout">{err}</p>}
    </section>
  );
}

/** How many properties, rooms and duplicate listings the host pays for. The bill is never below what's live. */
function PayingFor({ account, running, onDone }: { account: Account; running: boolean; onDone: () => void }) {
  const live: Counts = { homes: account.homes ?? account.listings, rooms: account.rooms ?? 0, dups: account.dups ?? 0 };
  const saved: Counts = { homes: Math.max(1, account.paidHomes ?? 0, live.homes), rooms: Math.max(account.paidRooms ?? 0, live.rooms), dups: Math.max(account.paidDups ?? 0, live.dups) };
  const [c, setC] = useState<Counts>(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; t: string } | null>(null);
  const plan = planByKey(account.plan) ?? PLANS[1];
  const iv: Interval = account.billingInterval === "year" ? "year" : "month";
  const changed = c.homes !== saved.homes || c.rooms !== saved.rooms || c.dups !== saved.dups;
  async function save() {
    setBusy(true); setNote(null);
    try { await api("/api/staff/billing/listings", { body: c }); setNote({ ok: true, t: running ? "Saved. Your subscription has been updated; the difference is part-month adjusted on your next bill." : "Saved. This is what you'll pay for." }); onDone(); }
    catch (e) { setNote({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  }
  return (
    <section className="panel">
      <div className="field" style={{ gap: 2 }}><h3>Listings you pay for</h3>
        <p className="muted small" style={{ margin: 0 }}>Paying for listings you&apos;re about to add? Set the numbers here. If you add more than this, the bill goes up to match.</p></div>
      <ListingPicker value={c} onChange={setC} packagePence={plan.pence} roomPence={plan.roomPence} billing={iv} live={live} />
      {note && <p className={`callout${note.ok ? " ok" : ""}`}>{note.t}</p>}
      <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy || !changed} onClick={save}>{busy ? "Saving…" : running ? "Update my subscription" : "Save"}</button>
    </section>
  );
}
