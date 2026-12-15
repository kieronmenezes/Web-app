"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import StaffGate from "@/components/StaffGate";
import WhatsAppConnect from "@/components/WhatsAppConnect";
import { ago } from "@/components/client";
import BookingSites, { type Status } from "./BookingSites";
import LiveListings from "./LiveListings";

/** Integrations: booking sites (Airbnb, Booking.com, Vrbo, Plum Guide), what's coming in from them, and WhatsApp. Admins only. */
export default function IntegrationsPage() {
  return (
    <StaffGate>{(me, _s, _a, refresh) => (
      <main className="wrap"><div className="col" style={{ gap: 18 }}>
        <header className="ig-head">
          <span className="label">Settings</span>
          <h1>Integrations</h1>
          <p className="muted">Connect the services TrustiHost works with. Airbnb is your main channel: its listings, bookings, calendar and guest messages all come straight into TrustiHost.</p>
        </header>
        {me.is_admin ? <Suspense><Integrations refresh={refresh} /></Suspense> : <p className="callout">Only admins can manage integrations.</p>}
      </div></main>
    )}</StaffGate>
  );
}

const n = (x: number, one: string, many = one + "s") => `${x.toLocaleString("en-GB")} ${x === 1 ? one : many}`;

function Integrations({ refresh }: { refresh: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const on = st?.configured ? st : null;
  const s = on?.stats;
  const rows: { title: string; text: string; href: string; go: string; ok: boolean }[] = s ? [
    { title: "Listings", ok: s.linked > 0, href: "/staff/properties", go: "Open listings",
      text: s.linked ? `${n(s.linked, "listing")} linked, with descriptions, amenities, house rules and photos.` : "None linked yet. Press Import now once a booking site is linked." },
    { title: "Bookings", ok: s.linked > 0, href: "/channels", go: "Open calendar",
      text: `${n(s.bookings, "current or upcoming booking")} with guest names, contact details and prices. New and cancelled bookings arrive instantly.` },
    { title: "Calendar", ok: s.linked > 0, href: "/channels", go: "Open calendar",
      text: `Matches the booking sites both ways. ${n(s.blockedNights, "night")} closed on the sites ${s.blockedNights === 1 ? "is" : "are"} blocked here, and ${n(s.closedNights, "night")} booked here or elsewhere ${s.closedNights === 1 ? "is" : "are"} closed on the sites.` },
    { title: "Guest messages", ok: s.conversations > 0 || s.linked > 0, href: "/inbox", go: "Open inbox",
      text: `${n(s.conversations, "conversation")} from Airbnb, Booking.com and Vrbo${s.unread ? `, ${s.unread} unread` : ""}. Reply from the inbox and it goes to the guest on the same site.${s.inboxAt ? ` Updated ${ago(s.inboxAt)}.` : ""}` },
  ] : [];
  return (<>
    <section className="ig-sec">
      <div className="ig-sec-h"><span className="ig-logo" aria-hidden="true">B</span><div><h2>Booking sites</h2><p className="muted small">Airbnb, Booking.com, Vrbo and Plum Guide.</p></div></div>
      <BookingSites onChange={refresh} onStatus={setSt} />
      {on && <LiveListings />}
      {on && s && (
        <details className="ig-sync">
          <summary><b>What&apos;s syncing</b><span className="ig-dots" aria-hidden="true">{rows.map((r) => <span key={r.title} className={`ig-dot${r.ok ? " ok" : ""}`} />)}</span><span className="muted small">{rows.every((r) => r.ok) ? "All in step" : "Tap to see"}</span></summary>
          {rows.map((r) => (
            <div key={r.title} className="ig-row">
              <span className={`ig-dot${r.ok ? " ok" : ""}`} aria-hidden="true" />
              <div className="grow"><b>{r.title}</b><p className="muted small">{r.text}</p></div>
              <Link href={r.href} className="btn small">{r.go}</Link>
            </div>
          ))}
          <p className="muted small">{on.syncedAt ? `Last full check ${ago(on.syncedAt)}. ` : ""}Dates closed by hand on a booking site show up within 10 minutes.</p>
        </details>
      )}
    </section>
    <section className="ig-sec" id="whatsapp">
      <div className="ig-sec-h"><span className="ig-logo wa" aria-hidden="true">W</span><div><h2>WhatsApp</h2><p className="muted small">Guest and team messages on WhatsApp, in the same inbox.</p></div></div>
      <WhatsAppConnect onChange={refresh} />
    </section>
  </>);
}
