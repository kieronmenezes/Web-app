import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { money, paymentInfo, requestByToken, sdb } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { amounts, cardOpen, confirmBookingPayment } from "@/lib/site-booking";
import PayButtons from "../../../PayButtons";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your booking", robots: { index: false } };

const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default async function BookingPage({ params, searchParams }: { params: Promise<{ handle: string; token: string }>; searchParams: Promise<{ paid?: string }> }) {
  const { handle, token } = await params;
  const site = await liveSite(handle);
  const first = await requestByToken(token);
  if (!site || !first || first.account_id !== site.account_id) notFound();
  // Back from Stripe: record the payment (Stripe is asked directly; the link alone proves nothing).
  const paidId = (await searchParams).paid;
  const back = !!paidId && await confirmBookingPayment(first.id, first.account_id, paidId).catch(() => false);
  const r = back ? (await requestByToken(token)) ?? first : first;
  const a = r.status === "confirmed" ? await amounts(r) : null;
  const card = r.status === "confirmed" && await cardOpen(r.account_id, site.settings, r);
  const s = await sdb();
  const [p] = await s<{ name: string; slug: string }[]>`select name, slug from properties where id = ${r.property_id}`;
  const total = Number(r.total ?? 0), cur = r.currency ?? "GBP";
  const pay = r.status === "confirmed" ? await paymentInfo(r.property_id, total, r.check_in) : null;
  const head = {
    inquiry: ["Inquiry sent", "The host will reply by email or phone soon. If they can offer your dates, your stay will be confirmed here and this page will show how to pay."],
    request: ["Request sent", "The host will check your dates and reply soon. Keep this page: it updates when they answer, and shows how to pay once your stay is confirmed."],
    confirmed: ["Your stay is booked", "Your dates are reserved. Your payment details, invoice and documents are below."],
    declined: ["The host couldn't accept this request", "Sorry, those dates aren't available. Try other dates, or get in touch."],
    cancelled: ["This booking was cancelled", "Get in touch with the host if you have any questions."],
  }[r.status];
  const c = site.settings;
  return (<main className="st-wrap st-done">
    <div className={`st-status ${r.status}`}>
      <h1>{head[0]}</h1>
      <p>{head[1]}</p>
      <p className="st-small">Booking reference <b>{r.ref}</b> · Bookmark this page to come back to it.</p>
    </div>
    <div className="st-cols">
      <section className="st-box">
        <h2>{p?.name}</h2>
        <ul className="st-list">
          <li>Check-in: <b>{nice(r.check_in)}</b></li>
          <li>Check-out: <b>{nice(r.check_out)}</b></li>
          <li>{r.guests} {r.guests === 1 ? "guest" : "guests"} · {r.status === "inquiry" ? "from" : "booked by"} {r.name}</li>
        </ul>
        {r.lines.length > 0 && <dl className="st-lines">
          {r.lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd>{l.amount < 0 ? "−" : ""}{money(Math.abs(l.amount), cur)}</dd></div>)}
          <div className="st-total"><dt>Total</dt><dd>{money(total, cur)}</dd></div>
        </dl>}
      </section>
      {pay && a && a.paid > 0 && <section className="st-box">
        <h2>Payments</h2>
        <p><span className={`st-paid${a.left > 0 ? " part" : ""}`}>{a.left > 0 ? "Part paid" : "Paid in full"}</span></p>
        <ul className="st-list">{r.payments.map((x, i) => <li key={i}>{money(x.amount, cur)} · {x.how} · {new Date(x.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</li>)}</ul>
        {a.left > 0 && <p>Still to pay: <b>{money(a.left, cur)}</b>{a.balanceDue ? <> by <b>{nice(a.balanceDue)}</b></> : null}.</p>}
        {card && <PayButtons site={site.handle} token={r.token} full={money(a.left, cur)} deposit={null} />}
      </section>}
      {pay && a && a.paid === 0 && card && <section className="st-box">
        <h2>Pay for your stay</h2>
        {a.depositNow !== null
          ? <p>Pay a deposit of <b>{money(a.depositNow, cur)}</b> now to secure your stay and the rest{a.balanceDue ? <> by <b>{nice(a.balanceDue)}</b></> : " before you arrive"}, or pay everything now.</p>
          : <p>Pay <b>{money(total, cur)}</b> to secure your stay.</p>}
        <PayButtons site={site.handle} token={r.token} full={money(a.left, cur)} deposit={a.depositNow !== null ? money(a.depositNow, cur) : null} />
      </section>}
      {pay && a && a.paid === 0 && !card && <section className="st-box">
        <h2>How to pay</h2>
        {pay.deposit !== null
          ? <p>Pay a deposit of <b>{money(pay.deposit, cur)}</b> now to secure your stay, and the rest (<b>{money(pay.balance!, cur)}</b>){pay.balanceDue ? <> by <b>{nice(pay.balanceDue)}</b></> : " before you arrive"}.</p>
          : <p>Pay <b>{money(total, cur)}</b> by bank transfer to secure your stay.</p>}
        {pay.accountNumber || pay.sortCode ? <dl className="st-bank">
          {pay.accountName && <div><dt>Account name</dt><dd>{pay.accountName}</dd></div>}
          {pay.bank && <div><dt>Bank</dt><dd>{pay.bank}</dd></div>}
          {pay.sortCode && <div><dt>Sort code</dt><dd>{pay.sortCode}</dd></div>}
          {pay.accountNumber && <div><dt>Account number</dt><dd>{pay.accountNumber}</dd></div>}
          <div><dt>Reference</dt><dd>{r.ref}</dd></div>
        </dl> : <p>The host will send you payment details.</p>}
        {pay.terms && <p className="st-pre st-small">{pay.terms}</p>}
      </section>}
    </div>
    {(r.status === "confirmed" || r.signed_at) && <section className="st-box">
      <h2>Your documents</h2>
      <div className="st-docs">
        {r.status === "confirmed" && <Link className="st-btn ghost" href={`/stay/${site.handle}/booking/${r.token}/invoice`}>Invoice</Link>}
        {r.signed_at && <Link className="st-btn ghost" href={`/stay/${site.handle}/booking/${r.token}/agreement`}>Signed rental agreement</Link>}
      </div>
    </section>}
    <section className="st-box">
      <h2>Questions?</h2>
      <p>Contact {c.name}{c.phone ? <> on <a href={`tel:${c.phone.replace(/[^+0-9]/g, "")}`}>{c.phone}</a></> : ""}{c.email ? <> or at <a href={`mailto:${c.email}?subject=Booking ${r.ref}`}>{c.email}</a></> : ""}.</p>
      {p && <p><Link href={`/stay/${site.handle}/stays/${p.slug}`}>‹ Back to {p.name}</Link></p>}
    </section>
  </main>);
}
