/** The invoice itself, as the host sees it and as it prints. Used in the Cleaning Portal and on the share link. */

export type PaperLine = { d: string; q: number; p: number };
export type PaperSender = { business: string; address: string; email: string; phone: string; payment: string; tax_label: string; tax_no: string; colour: string; footer: string; logo: string | null };
export type PaperInvoice = {
  number: string; status: string; issue_date: string; due_date: string | null; bill_to: string; items?: PaperLine[]; notes: string;
  currency: string; tax_rate: number; subtotal: number; tax: number; total: number; paid_at: string | null; sender: PaperSender | null;
  card?: boolean; paid_by_card?: boolean;
};

export const money = (pence: number, currency: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(pence / 100);
export const dateText = (d: string) => new Date(d.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const qty = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2));

export default function InvoicePaper({ inv }: { inv: PaperInvoice }) {
  const s = inv.sender;
  const colour = s?.colour && /^#[0-9a-f]{6}$/i.test(s.colour) ? s.colour : "#1f5c3a";
  return (
    <article className="inv-paper" style={{ ["--inv" as string]: colour }} aria-label={`Invoice ${inv.number}`}>
      {inv.status === "paid" && <div className="inv-stamp" aria-label="Paid">Paid</div>}
      {inv.status === "cancelled" && <div className="inv-stamp void" aria-label="Cancelled">Cancelled</div>}
      <header className="inv-top">
        <div className="inv-brand">
          {s?.logo ? <img src={s.logo} alt={s.business} className="inv-logo" /> : <span className="inv-mono" aria-hidden="true">{(s?.business || "?").replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•"}</span>}
          <div><b>{s?.business}</b>{s?.address && <span className="inv-pre">{s.address}</span>}
            {(s?.email || s?.phone) && <span>{[s?.email, s?.phone].filter(Boolean).join(" · ")}</span>}
            {s?.tax_no && <span>{s.tax_label || "VAT"} no. {s.tax_no}</span>}</div>
        </div>
        <div className="inv-title"><h2>Invoice</h2><span>{inv.number}</span></div>
      </header>
      <section className="inv-meta">
        <div><span className="inv-k">Bill to</span><span className="inv-pre"><b>{inv.bill_to}</b></span></div>
        <div className="inv-dates">
          <div><span className="inv-k">Date</span>{dateText(inv.issue_date)}</div>
          {inv.due_date && <div><span className="inv-k">Due</span>{dateText(inv.due_date)}</div>}
          {inv.status === "paid" && inv.paid_at && <div><span className="inv-k">Paid</span>{dateText(inv.paid_at)}</div>}
        </div>
      </section>
      <table className="inv-lines">
        <thead><tr><th>Description</th><th className="n">Qty</th><th className="n">Price</th><th className="n">Amount</th></tr></thead>
        <tbody>{(inv.items ?? []).map((l, i) => <tr key={i}><td>{l.d}</td><td className="n">{qty(l.q)}</td><td className="n">{money(l.p, inv.currency)}</td><td className="n">{money(Math.round(l.q * l.p), inv.currency)}</td></tr>)}</tbody>
      </table>
      <div className="inv-totals">
        {inv.tax > 0 || inv.tax_rate > 0 ? <>
          <div><span>Subtotal</span><span>{money(inv.subtotal, inv.currency)}</span></div>
          <div><span>{s?.tax_label || "VAT"} ({inv.tax_rate}%)</span><span>{money(inv.tax, inv.currency)}</span></div>
        </> : null}
        <div className="inv-total"><span>Total {inv.status === "paid" ? "paid" : "due"}</span><span>{money(inv.total, inv.currency)}</span></div>
      </div>
      {inv.status === "paid" && inv.paid_by_card && inv.paid_at && <p className="inv-card-paid">✓ Paid by card on {dateText(inv.paid_at)}</p>}
      {(s?.payment || inv.notes || (inv.card && inv.status === "sent")) && <section className="inv-foot">
        {inv.card && inv.status === "sent" && !s?.payment && <div><span className="inv-k">How to pay</span><span>By card in TrustiHost.</span></div>}
        {s?.payment && <div><span className="inv-k">How to pay</span>{inv.card && inv.status === "sent" && <span>By card in TrustiHost, or by bank transfer:</span>}<span className="inv-pre">{s.payment}</span>{inv.number && <span className="muted small">Please use {inv.number} as the reference.</span>}</div>}
        {inv.notes && <div><span className="inv-k">Notes</span><span className="inv-pre">{inv.notes}</span></div>}
      </section>}
      {s?.footer && <p className="inv-thanks">{s.footer}</p>}
    </article>
  );
}
