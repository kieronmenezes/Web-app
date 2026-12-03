"use client";
import Link from "next/link";
import { Suspense, use, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api } from "@/components/client";
import InvoicePaper, { dateText, money } from "@/components/InvoicePaper";
import { isNativeApp } from "@/components/app-mode";
import Editor from "../Editor";
import { STATUS, type Invoice } from "../lib";

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl inv-wide"><Suspense><View id={id} me={me} /></Suspense></div></main>}</StaffGate>;
}

type Data = { invoice: Invoice; side: "cleaner" | "host"; share: string | null };

function View({ id, me }: { id: string; me: Me }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [paying, setPaying] = useState(false);
  const [paidOn, setPaidOn] = useState(new Date().toLocaleDateString("en-CA"));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const justSent = useSearchParams().get("sent") === "1";
  const load = useCallback(() => api<Data>(`/api/cleaning/invoices/${id}`).then((d) => { setData(d); window.dispatchEvent(new Event("th:counts")); }).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  if (err && !data) return <><Link className="cl-back" href="/cleaning/invoices">‹ Invoices</Link><p className="callout">{err}</p></>;
  if (!data) return <p className="muted">Loading…</p>;
  const inv = data.invoice;
  const host = data.side === "host";
  if (!host && inv.status === "draft") return <Editor as={inv.as} hostName={inv.host} existing={inv} />;

  async function act(action: string, body: Record<string, unknown> = {}, done = "") {
    setBusy(true); setErr(""); setMsg("");
    try { await api(`/api/cleaning/invoices/${id}`, { method: "PATCH", body: { action, ...body } }); await load(); setMsg(done); setPaying(false); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function share() {
    if (!data?.share) return;
    const url = window.location.origin + data.share;
    try {
      if (navigator.share) { await navigator.share({ title: `Invoice ${inv.number}`, url }); return; }
      await navigator.clipboard.writeText(url); setMsg("Link copied. Anyone with the link can view and download this invoice.");
    } catch { /* closed the share sheet */ }
  }
  const who = host ? inv.sender?.business || inv.cleaner : inv.host;

  return (<>
    <Link className="cl-back noprint" href="/cleaning/invoices">‹ Invoices</Link>
    <div className="cl-head noprint">
      <div className="grow">
        <span className="label">{host ? `From ${who}` : `To ${who}`}</span>
        <h1>{inv.number} · {money(inv.total, inv.currency)}</h1>
        <p><span className={`ios-pill inv-pill ${inv.status}${inv.overdue ? " late" : ""}`}>{inv.overdue ? "Overdue" : STATUS[inv.status]}</span>
          {inv.status === "paid" && inv.paid_at && <span className="muted small"> on {dateText(inv.paid_at)}{inv.paid_note ? ` · ${inv.paid_note}` : ""}</span>}
          {inv.status === "sent" && inv.due_date && <span className="muted small"> · due {dateText(inv.due_date)}</span>}</p>
      </div>
    </div>
    {justSent && inv.status === "sent" && !host && <p className="callout ok noprint" role="status">Sent ✓ {inv.host} has been told. You&apos;ll get a notification when it&apos;s marked as paid.</p>}

    <div className="inv-actions noprint">
      {host && inv.status === "sent" && !paying && <button className="ios-btn" onClick={() => setPaying(true)}>✓ Mark as paid</button>}
      {host && inv.status === "paid" && <button className="ios-btn ghost" disabled={busy} onClick={() => act("unpaid", {}, "Marked as not paid.")}>Undo paid</button>}
      {host && <Link className="ios-btn ghost" href={`/cleaning/messages?c=${inv.as}`}>Message {inv.cleaner.split(" ")[0]}</Link>}
      {!isNativeApp() && <button className="ios-btn ghost" onClick={() => window.print()}>Download PDF</button>}
      {data.share && !host && <button className="ios-btn ghost" onClick={share}>Share link</button>}
      {!host && inv.status === "sent" && <>
        <button className="ios-btn ghost" disabled={busy} onClick={() => act("unsend", {}, "Taken back. It's a draft again, so you can change it and send it again.")}>Take back to edit</button>
        <button className="ios-btn ghost" disabled={busy} onClick={() => { if (confirm("Cancel this invoice? The host will see it as cancelled.")) act("cancel", {}, "Invoice cancelled."); }}>Cancel invoice</button>
      </>}
    </div>

    {paying && <form className="ios-card cl-sheet noprint" onSubmit={(e) => { e.preventDefault(); act("paid", { date: paidOn, note }, `Marked as paid. ${inv.cleaner.split(" ")[0]} has been told.`); }}>
      <h3>Mark {inv.number} as paid</h3>
      <div className="inv-grid">
        <label className="field"><span className="label">Paid on</span><input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></label>
        <label className="field"><span className="label">Note (optional)</span><input value={note} placeholder="e.g. Bank transfer" onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <div className="cl-actions"><button className="ios-btn" disabled={busy}>{busy ? "Saving…" : `Paid ${money(inv.total, inv.currency)}`}</button><button type="button" className="ios-btn ghost" onClick={() => setPaying(false)}>Not yet</button></div>
    </form>}

    {err && <p className="callout noprint" role="alert">{err}</p>}
    {msg && <p className="callout ok noprint" role="status">{msg}</p>}
    <InvoicePaper inv={inv} />
    {me.cleaning_only && <p className="muted small noprint" style={{ textAlign: "center" }}>Change your logo and details in <Link href="/cleaning/invoices/details">Logo &amp; details</Link>. Sent invoices keep the details they were sent with.</p>}
  </>);
}
