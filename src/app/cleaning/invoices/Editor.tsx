"use client";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/components/client";
import InvoicePaper, { money } from "@/components/InvoicePaper";
import { pence, pounds, shortDay, type Invoice, type Line, type Profile, type Unbilled } from "./lib";

type Row = { d: string; q: string; p: string; clean_id?: string | null };
const toRow = (l: Line): Row => ({ d: l.d, q: String(l.q), p: pounds(l.p), clean_id: l.clean_id ?? null });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const plus = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Makes or edits a draft invoice, with a live preview of exactly what the host will see. */
export default function Editor({ as, hostName, existing }: { as: string; hostName: string; existing?: Invoice }) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [unbilled, setUnbilled] = useState<Unbilled[] | null>(null);
  const [number, setNumber] = useState(existing?.number ?? "");
  const [issue, setIssue] = useState(existing?.issue_date ?? today());
  const [due, setDue] = useState(existing?.due_date ?? "");
  const [billTo, setBillTo] = useState(existing?.bill_to ?? "");
  const [rows, setRows] = useState<Row[]>(existing?.items?.map(toRow) ?? []);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [taxRate, setTaxRate] = useState(existing ? String(existing.tax_rate) : "");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    api<{ profile: Profile }>("/api/cleaning/invoices/profile").then(({ profile: p }) => {
      setProfile(p);
      if (!existing) {
        setNumber(`${p.prefix}${String(p.next_no).padStart(4, "0")}`);
        setDue(plus(today(), p.terms));
        setTaxRate(String(p.tax_rate));
      }
      setPrice(p.rate ? pounds(p.rate) : "");
    }).catch((e) => setErr(e.message));
    api<{ cleans: Unbilled[] }>(`/api/cleaning/invoices/cleans?as=${as}${existing ? `&except=${existing.id}` : ""}`).then((r) => {
      setUnbilled(r.cleans);
      if (!existing) setPicked(new Set(r.cleans.map((c) => c.id)));
    }).catch(() => setUnbilled([]));
    if (!existing) api<{ invoices: Invoice[] }>("/api/cleaning/invoices").then((r) => {
      const last = r.invoices.find((i) => i.as === as && i.bill_to);
      setBillTo((b) => b || last?.bill_to || hostName);
    }).catch(() => setBillTo((b) => b || hostName));
  }, [as, existing, hostName]);

  const onInvoice = new Set(rows.map((r) => r.clean_id).filter(Boolean));
  const available = (unbilled ?? []).filter((c) => !onInvoice.has(c.id));
  const lines = rows.map((r) => ({ d: r.d.trim(), q: Number(r.q) || 0, p: pence(r.p) ?? 0, clean_id: r.clean_id ?? null }));
  const rate = Number(taxRate) || 0;
  const subtotal = lines.reduce((n, l) => n + Math.round(l.q * l.p), 0);
  const tax = Math.round((subtotal * rate) / 100);
  const currency = existing?.currency ?? profile?.currency ?? "GBP";
  const paper = {
    number, status: "draft", issue_date: issue, due_date: due || null, bill_to: billTo, items: lines.filter((l) => l.d), notes,
    currency, tax_rate: rate, subtotal, tax, total: subtotal + tax, paid_at: null, sender: profile,
  };

  function addCleans() {
    const p = pence(price);
    if (p === null) { setErr("Enter the price per clean, like 45 or 45.50."); return; }
    const add = available.filter((c) => picked.has(c.id)).map((c) => ({ d: `Clean: ${c.property}, ${shortDay(c.day)}`, q: "1", p: pounds(p), clean_id: c.id }));
    setRows((r) => [...r.filter((x) => x.d.trim() || x.p.trim()), ...add]);
    setPicked(new Set()); setErr("");
  }
  const set = (i: number, k: keyof Row, v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  async function save(send: boolean) {
    setErr("");
    const bad = rows.findIndex((r) => pence(r.p) === null || (r.q.trim() && !Number.isFinite(Number(r.q))));
    if (bad >= 0) { setErr(`Line ${bad + 1}: enter the price as a number, like 45 or 45.50.`); return; }
    const items = lines.filter((l) => l.d);
    if (!items.length) { setErr("Add at least one line: tick your cleans above, or add a line."); return; }
    const body = { number, issue_date: issue, due_date: due || null, bill_to: billTo, items, notes, tax_rate: rate };
    setBusy(true);
    try {
      let id = existing?.id;
      if (id) await api(`/api/cleaning/invoices/${id}`, { method: "PATCH", body: { ...body, action: send ? "send" : "save" } });
      else {
        id = (await api<{ id: string }>("/api/cleaning/invoices", { body: { ...body, as } })).id;
        if (send) await api(`/api/cleaning/invoices/${id}`, { method: "PATCH", body: { action: "send" } });
      }
      router.push(`/cleaning/invoices/${id}${send ? "?sent=1" : ""}`);
      if (existing) router.refresh();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  async function remove() {
    if (!existing || !(await confirmBox("Delete this draft?"))) return;
    try { await api(`/api/cleaning/invoices/${existing.id}`, { method: "DELETE" }); router.push("/cleaning/invoices"); } catch (e) { setErr((e as Error).message); }
  }

  return (<>
    <Link className="cl-back" href="/cleaning/invoices">‹ Invoices</Link>
    <div className="cl-head">
      <div className="grow"><span className="label">{existing ? "Draft invoice" : "New invoice"} · for {hostName}</span><h1>{number || "Invoice"}</h1></div>
      <div className="cl-actions inv-phone-only"><button className="ios-btn ghost" onClick={() => setPreview(!preview)}>{preview ? "Edit" : "Preview"}</button></div>
    </div>
    <div className={`inv-edit${preview ? " show-preview" : ""}`}>
      <div className="inv-form">
        {profile && !profile.payment && !profile.logo && <Link href="/cleaning/invoices/details" className="inv-setup small-setup"><span className="grow"><b>Add your logo and bank details</b><span className="muted small">So the host knows how to pay you.</span></span><span className="cl-go">Set up</span></Link>}

        <section className="ios-card">
          <h3>Your cleans</h3>
          {unbilled === null ? <p className="muted small">Loading your finished cleans…</p>
            : !available.length ? <p className="muted small">{unbilled.length ? "All your finished cleans are on this invoice." : `No finished cleans for ${hostName} waiting to be invoiced. Add lines yourself below.`}</p>
            : <>
              <p className="muted small">Finished cleans for {hostName} that aren&apos;t on an invoice yet.</p>
              <div className="inv-picks">
                <label className="inv-pick all"><input type="checkbox" checked={available.every((c) => picked.has(c.id))} onChange={(e) => setPicked(e.target.checked ? new Set(available.map((c) => c.id)) : new Set())} /> <b>Select all ({available.length})</b></label>
                {available.map((c) => <label key={c.id} className="inv-pick"><input type="checkbox" checked={picked.has(c.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(c.id); else n.delete(c.id); setPicked(n); }} /> <span className="grow">{c.property}</span><span className="muted small">{shortDay(c.day)}</span></label>)}
              </div>
              <div className="inv-addrow">
                <label className="field inv-price"><span className="label">Price per clean</span><input inputMode="decimal" value={price} placeholder="45.00" onChange={(e) => setPrice(e.target.value)} /></label>
                <button className="ios-btn" type="button" onClick={addCleans} disabled={!picked.size}>Add {picked.size || ""} clean{picked.size === 1 ? "" : "s"}</button>
              </div>
            </>}
        </section>

        <section className="ios-card">
          <h3>Lines</h3>
          {rows.length === 0 && <p className="muted small">Nothing on the invoice yet.</p>}
          <div className="inv-rows">
            {rows.map((r, i) => (
              <div key={i} className="inv-line">
                <input className="d" aria-label={`Line ${i + 1} description`} placeholder="Description, e.g. Laundry" value={r.d} onChange={(e) => set(i, "d", e.target.value)} />
                <input className="q" aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={r.q} onChange={(e) => set(i, "q", e.target.value)} />
                <span className="x" aria-hidden="true">×</span>
                <input className="p" aria-label={`Line ${i + 1} price`} inputMode="decimal" placeholder="0.00" value={r.p} onChange={(e) => set(i, "p", e.target.value)} />
                <button type="button" className="inv-del" aria-label={`Remove line ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
          </div>
          <div className="cl-actions">
            <button type="button" className="ios-act" onClick={() => setRows([...rows, { d: "", q: "1", p: "" }])}>+ Add a line</button>
            <button type="button" className="ios-act" onClick={() => setRows([...rows, { d: "Laundry", q: "1", p: "" }])}>+ Laundry</button>
            <button type="button" className="ios-act" onClick={() => setRows([...rows, { d: "Supplies (receipt attached)", q: "1", p: "" }])}>+ Supplies</button>
            <button type="button" className="ios-act" onClick={() => setRows([...rows, { d: "Extra hours", q: "1", p: "" }])}>+ Extra hours</button>
          </div>
          <div className="inv-sum"><span>Total</span><b>{money(subtotal + tax, currency)}</b></div>
        </section>

        <section className="ios-card">
          <h3>Details</h3>
          <div className="inv-grid">
            <label className="field"><span className="label">Invoice number</span><input value={number} onChange={(e) => setNumber(e.target.value)} /></label>
            <label className="field"><span className="label">{profile?.tax_label || "VAT"} %</span><input inputMode="decimal" value={taxRate} placeholder="0" onChange={(e) => setTaxRate(e.target.value)} /></label>
            <label className="field"><span className="label">Date</span><input type="date" value={issue} onChange={(e) => setIssue(e.target.value)} /></label>
            <label className="field"><span className="label">Due</span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          </div>
          <label className="field"><span className="label">Bill to</span><textarea rows={3} value={billTo} onChange={(e) => setBillTo(e.target.value)} /></label>
          <label className="field"><span className="label">Notes (optional)</span><textarea rows={2} value={notes} placeholder="Anything the host should know" onChange={(e) => setNotes(e.target.value)} /></label>
        </section>

        {err && <p className="callout" role="alert">{err}</p>}
        <div className="inv-send">
          <button className="ios-btn cl-big" disabled={busy} onClick={() => save(true)}>{busy ? "Sending…" : `Send to ${hostName}`}</button>
          <div className="cl-actions">
            <button className="ios-btn ghost" disabled={busy} onClick={() => save(false)}>Save draft</button>
            {existing && <button className="ios-btn ghost" disabled={busy} onClick={remove}>Delete draft</button>}
          </div>
        </div>
      </div>
      <div className="inv-preview" aria-label="Preview">
        <span className="label">Preview: what {hostName} will see</span>
        {profile ? <InvoicePaper inv={paper} /> : <p className="muted">Loading…</p>}
      </div>
    </div>
  </>);
}
