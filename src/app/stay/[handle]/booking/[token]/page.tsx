import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { money, paymentInfo, requestByToken, sdb } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your booking", robots: { index: false } };

const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default async function BookingPage({ params }: { params: Promise<{ handle: string; token: string }> }) {
  const { handle, token } = await params;
  const site = await liveSite(handle);
  const r = await requestByToken(token);
  if (!site || !r || r.account_id !== site.account_id) notFound();
  const s = await sdb();
  const [p] = await s<{ name: string; slug: string }[]>`select name, slug from properties where id = ${r.property_id}`;
  const total = Number(r.total ?? 0), cur = r.currency ?? "GBP";
  const pay = r.status === "confirmed" ? await paymentInfo(r.property_id, total, r.check_in) : null;
  const head = {
    inquiry: ["Inquiry sent", "The host will reply by email or phone soon. If they can offer your dates, your stay will be confirmed here and this page will show how to pay."],
    request: ["Request sent", "The host will check your dates and reply soon. Keep this page: it updates when they answer, and shows how to pay once your stay is confirmed."],
    confirmed: ["Your stay is booked", "Your dates are reserved. Here's how to pay."],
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
      {pay && <section className="st-box">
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
    <section className="st-box">
      <h2>Questions?</h2>
      <p>Contact {c.name}{c.phone ? <> on <a href={`tel:${c.phone.replace(/[^+0-9]/g, "")}`}>{c.phone}</a></> : ""}{c.email ? <> or at <a href={`mailto:${c.email}?subject=Booking ${r.ref}`}>{c.email}</a></> : ""}.</p>
      {p && <p><Link href={`/stay/${site.handle}/stays/${p.slug}`}>‹ Back to {p.name}</Link></p>}
    </section>
  </main>);
}
