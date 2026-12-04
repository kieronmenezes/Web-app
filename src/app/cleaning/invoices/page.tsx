"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api } from "@/components/client";
import { money } from "@/components/InvoicePaper";
import { STATUS, shortDay, sumText, type Invoice, type Status } from "./lib";

export default function InvoicesPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl"><Invoices me={me} /></div></main>}</StaffGate>;
}

type Data = { side: "cleaner" | "host"; invoices: Invoice[]; hosts?: { as: string; host: string }[]; ready?: boolean; card?: boolean };
type Filter = "all" | Status;

function Invoices({ me }: { me: Me }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter | null>(null);
  const [pick, setPick] = useState(false);
  const router = useRouter();
  const load = () => api<Data>("/api/cleaning/invoices").then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const host = data?.side === "host";
  const f: Filter = filter ?? (host ? "sent" : "all");
  const list = useMemo(() => (data?.invoices ?? []).filter((i) => f === "all" || i.status === f), [data, f]);
  if (!me.cleaning_only && !me.is_admin) return <p className="callout">Invoices are for hosts and their cleaners.</p>;
  if (err && !data) return <p className="callout">{err}</p>;
  if (!data) return <p className="muted">Loading…</p>;

  const waiting = data.invoices.filter((i) => i.status === "sent");
  const month = new Date().toISOString().slice(0, 7);
  const paidMonth = data.invoices.filter((i) => i.status === "paid" && i.paid_at?.slice(0, 7) === month);
  const drafts = data.invoices.filter((i) => i.status === "draft");
  const hosts = data.hosts ?? [];

  function newInvoice() {
    if (hosts.length === 1) router.push(`/cleaning/invoices/new?host=${hosts[0].as}`);
    else setPick(!pick);
  }
  async function markPaid(i: Invoice) {
    try { await api(`/api/cleaning/invoices/${i.id}`, { method: "PATCH", body: { action: "paid" } }); load(); window.dispatchEvent(new Event("th:counts")); }
    catch (e) { setErr((e as Error).message); }
  }

  const tabs: [Filter, string][] = host ? [["sent", "To pay"], ["paid", "Paid"], ["all", "All"]] : [["all", "All"], ["draft", "Drafts"], ["sent", "Waiting"], ["paid", "Paid"]];
  return (<>
    {me.cleaning_only && <Link className="cl-back" href="/cleaning">‹ My cleans</Link>}
    <div className="cl-head">
      <div className="grow">
        <span className="label">Cleaning Portal</span>
        <h1>{host ? "Cleaner invoices" : "Invoices"}</h1>
        <p className="muted">{host ? "Invoices your cleaners send you. Tick them off once you've paid." : "Bill your hosts for your cleans. They're told straight away, and you're told when it's paid."}</p>
      </div>
      {!host && <div className="cl-actions">
        <Link className="ios-btn ghost" href="/cleaning/invoices/details">Logo &amp; details</Link>
        <button className="ios-btn" onClick={newInvoice} disabled={!hosts.length}>+ New invoice</button>
      </div>}
    </div>

    {pick && <div className="ios-card cl-sheet">
      <h3>Who is this invoice for?</h3>
      <div className="cl-hosts">{hosts.map((h) => <Link key={h.as} href={`/cleaning/invoices/new?host=${h.as}`}>{h.host}</Link>)}</div>
    </div>}

    {!host && !data.ready && <Link href="/cleaning/invoices/details" className="inv-setup">
      <span className="inv-setup-ic" aria-hidden="true">✦</span>
      <span className="grow"><b>Make your invoices look like yours</b><span className="muted small">Add your logo, colour and bank details once. Every invoice uses them.</span></span>
      <span className="cl-go">Set up</span>
    </Link>}
    {!host && data.ready && !data.card && <Link href="/cleaning/invoices/details#card" className="inv-setup">
      <span className="inv-setup-ic" aria-hidden="true">£</span>
      <span className="grow"><b>Let hosts pay you by card</b><span className="muted small">Connect your own Stripe account. Hosts pay in one tap and the money goes straight to your bank.</span></span>
      <span className="cl-go">Set up</span>
    </Link>}
    {err && <p className="callout">{err}</p>}

    <div className="cl-stats inv-stats" role="group" aria-label="Invoices at a glance">
      <div className="cl-stat warn"><b>{sumText(waiting)}</b><span>{host ? `To pay (${waiting.length})` : `Waiting to be paid (${waiting.length})`}</span></div>
      <div className="cl-stat ready"><b>{sumText(paidMonth)}</b><span>Paid this month</span></div>
      {!host && <div className="cl-stat"><b>{drafts.length}</b><span>Drafts</span></div>}
    </div>

    <div className="ios-seg inv-seg" role="group" aria-label="Show">
      {tabs.map(([k, label]) => <button key={k} aria-pressed={f === k} onClick={() => setFilter(k)}>{label}</button>)}
    </div>

    {list.length === 0 ? <div className="cl-empty">
      <b>{host ? (f === "sent" ? "Nothing to pay" : "No invoices yet") : "No invoices here yet"}</b>
      <span>{host ? "When a cleaner sends you an invoice, it appears here and you get a notification." : "Tap “New invoice”. Your finished cleans are ready to add in one go."}</span>
    </div> : <div className="ios-group">
      {list.map((i) => (
        <div key={i.id} className="ios-cell inv-row">
          <Link href={`/cleaning/invoices/${i.id}`} className="inv-row-main">
            <span className={`inv-dot ${i.status}${i.overdue ? " late" : ""}`} aria-hidden="true" />
            <span className="grow">
              <b>{host ? i.business || i.cleaner : hosts.length > 1 || !me.cleaning_only ? i.host : i.number}</b>
              <span className="muted small">{host || hosts.length > 1 ? `${i.number} · ` : ""}{shortDay(i.issue_date)}{i.status === "sent" && i.due_date ? ` · due ${shortDay(i.due_date)}` : ""}</span>
            </span>
            <span className="inv-amt"><b>{money(i.total, i.currency)}</b><span className={`ios-pill inv-pill ${i.status}${i.overdue ? " late" : ""}`}>{i.overdue ? "Overdue" : STATUS[i.status]}</span></span>
          </Link>
          {host && i.status === "sent" && <button className="ios-act" onClick={() => markPaid(i)}>✓ Mark paid</button>}
        </div>
      ))}
    </div>}
  </>);
}
