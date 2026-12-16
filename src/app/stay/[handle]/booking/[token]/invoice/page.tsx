import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { money, requestByToken, sdb } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import PrintButton from "../../../../PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice", robots: { index: false } };

const nice = (d: string) => new Date(d.length === 10 ? d + "T12:00:00Z" : d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The guest's invoice for a direct booking: printable, and always up to date with what's been paid. */
export default async function InvoicePage({ params }: { params: Promise<{ handle: string; token: string }> }) {
  const { handle, token } = await params;
  const site = await liveSite(handle);
  const r = await requestByToken(token);
  if (!site || !r || r.account_id !== site.account_id || (r.status !== "confirmed" && r.status !== "cancelled")) notFound();
  const s = await sdb();
  const [p] = await s<{ name: string; address: string; city: string }[]>`select name, address, city from properties where id = ${r.property_id}`;
  const cur = r.currency ?? "GBP", total = Number(r.total ?? 0), paid = Number(r.paid ?? 0), left = Math.max(0, Math.round((total - paid) * 100) / 100);
  const c = site.settings, d = r.details ?? {};
  const addr = [d.address, d.city, d.postcode, d.country].filter(Boolean);
  return (<main className="st-doc">
    <p className="st-noprint" style={{ display: "flex", gap: 12, alignItems: "center" }}><Link href={`/stay/${site.handle}/booking/${r.token}`}>‹ Back to your booking</Link><PrintButton /></p>
    <div className="st-doc-head">
      <div><h1>Invoice</h1><p>Invoice number <b>INV-{r.ref}</b><br />Date {nice(r.created_at)}</p></div>
      <div style={{ textAlign: "right" }}><b>{c.name}</b>{c.email && <><br />{c.email}</>}{c.phone && <><br />{c.phone}</>}</div>
    </div>
    <div className="st-doc-head">
      <div><span className="st-small st-muted">Billed to</span><br /><b>{r.name}</b>{addr.map((l) => <span key={l}><br />{l}</span>)}<br />{r.email}{r.phone && <><br />{r.phone}</>}</div>
      <div style={{ textAlign: "right" }}>{r.status === "cancelled" ? <span className="st-stamp due">CANCELLED</span> : left > 0 ? <span className="st-stamp due">{paid > 0 ? "PART PAID" : "DUE"}</span> : <span className="st-stamp">PAID</span>}</div>
    </div>
    <p><b>{p?.name}</b>{p?.address || p?.city ? `, ${[p.address, p.city].filter(Boolean).join(", ")}` : ""}<br />{nice(r.check_in)} to {nice(r.check_out)} · {r.guests} {r.guests === 1 ? "guest" : "guests"} · booking {r.ref}</p>
    <table>
      <thead><tr><th>Description</th><th className="r">Amount</th></tr></thead>
      <tbody>
        {r.lines.map((l) => <tr key={l.label}><td>{l.label}</td><td className="r">{l.amount < 0 ? "−" : ""}{money(Math.abs(l.amount), cur)}</td></tr>)}
        <tr className="st-doc-tot"><td>Total</td><td className="r">{money(total, cur)}</td></tr>
        {r.payments.map((x, i) => <tr key={i}><td>Paid {nice(x.at)} · {x.how}</td><td className="r">−{money(x.amount, cur)}</td></tr>)}
        <tr className="st-doc-tot"><td>{left > 0 ? "Amount due" : "Balance"}</td><td className="r">{money(left, cur)}</td></tr>
      </tbody>
    </table>
    <p className="st-small st-muted">Thank you for booking direct with {c.name}.</p>
  </main>);
}
