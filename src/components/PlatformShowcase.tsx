"use client";

import { ExchangeDemo } from "./BookingExchange";
import { CleaningMock, DirectMock, MaintenanceMock, OnboardingMock, WhatsAppMock } from "./FeatureTabs";

/** Real screens from the TrustiHost app (guest names blurred), for the tools we have them for. */
const SHOTS: Record<string, { src: string; alt: string; caption: string }[]> = {
  inbox: [{ src: "/showcase/inbox-sites.webp", alt: "TrustiHost inbox with Airbnb, Booking.com, Vrbo and direct booking conversations together", caption: "Every booking site in one inbox, with unread counts and filters for guests staying or arriving." }],
  channels: [
    { src: "/showcase/calendar.webp", alt: "TrustiHost multi-calendar showing 42 listings and their bookings", caption: "Every listing on one timeline. Tap a night to change the price, minimum stay or block it." },
    { src: "/showcase/inbox-sites.webp", alt: "Bookings from every site arriving in one TrustiHost inbox", caption: "Bookings and messages from every site arrive in one place." },
  ],
  whatsapp: [{ src: "/showcase/whatsapp.webp", alt: "WhatsApp messages inside TrustiHost", caption: "WhatsApp chats with guests and your team, saved next to your bookings." }],
  maintenance: [{ src: "/showcase/guest-report.webp", alt: "Guest screen asking what's not working", caption: "Guests tap what's wrong, try a quick fix, add photos and send. Your team gets the job straight away." }],
  "guest-portal": [{ src: "/showcase/guest-report.webp", alt: "Guest screen asking what's not working", caption: "No app or account: guests scan the QR code, tap what's wrong and get help in their language." }],
  onboarding: [{ src: "/showcase/onboarding.webp", alt: "Property onboarding with safety and compliance checklist", caption: "Every detail and certificate for a new property, with a compliance score at a glance." }],
  connect: [{ src: "/showcase/pass-on.webp", alt: "Passing on a booking in TrustiHost", caption: "Pass on a booking you can't take. Hosts see the area, dates and needs, never the guest." }],
  cleaning: [{ src: "/showcase/checklist.webp", alt: "Cleaner's room-by-room checklist", caption: "Cleaners work through a room-by-room checklist on their phone, starting with a video walkthrough." }, { src: "/showcase/cleaning.webp", alt: "TrustiHost cleaning board with cleans to start, in progress and guest ready", caption: "See which cleans are waiting, which are under way and which are overdue, by cleaner and by listing." }],
  inspections: [{ src: "/showcase/cleaning.webp", alt: "TrustiHost cleaning board", caption: "Every clean is tracked from start to guest-ready, with tasks ticked off as they go." }],
};

/** A pretend screen for tools we don't have a real screenshot of yet. */
const MOCKS: Record<string, React.ComponentType> = {
  whatsapp: WhatsAppMock,
  maintenance: MaintenanceMock,
  "guest-portal": MaintenanceMock,
  connect: ExchangeDemo,
  direct: DirectMock,
  onboarding: OnboardingMock,
  cleaning: CleaningMock,
};

export default function PlatformShowcase({ k, name }: { k: string; name: string }) {
  const shots = SHOTS[k];
  const Mock = shots ? undefined : MOCKS[k];
  if (!shots && !Mock) return null;
  return (
    <section className="ed-sec pf-show" aria-labelledby="pf-show-h">
      <div className="ed-wrap">
        <p className="ed-label">See it in action</p>
        <h2 id="pf-show-h">What {name} looks like</h2>
        {shots?.map((s) => (
          <figure key={s.src} className="pf-shot">
            <div className="pf-frame">
              <span className="pf-bar" aria-hidden="true"><i /><i /><i /><b>trustihost.com</b></span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.src} alt={s.alt} loading="lazy" width={1365} height={1043} />
            </div>
            <figcaption>{s.caption}</figcaption>
          </figure>
        ))}
        {Mock && <div className={`pf-mock ft-screen${k === "connect" ? " bare" : ""}`}><Mock /></div>}
        {Mock && <p className="pf-note">An example screen with sample data.</p>}
      </div>
    </section>
  );
}
