"use client";

import { useState } from "react";
import { ExchangeDemo } from "./BookingExchange";

/** Home page: one card, a row of tabs, and a small pretend screen for each thing TrustiHost does. */
const TABS = [
  { key: "calendar", label: "Channel manager", title: "Connected to every booking site", text: "TrustiHost links to Airbnb, Booking.com, Vrbo, Expedia and more. Bookings, prices and availability stay in sync, so a booking on one site closes the dates everywhere else." },
  { key: "inbox", label: "Inbox", title: "Every guest message, one inbox", text: "Reply to guests from every booking site in one place, and see their stay right next to the chat." },
  { key: "whatsapp", label: "WhatsApp", title: "WhatsApp, built in", text: "Connect your WhatsApp number and chat with guests and your team from the same inbox as your booking sites." },
  { key: "maintenance", label: "Maintenance", title: "Guests report faults in seconds", text: "Every listing gets its own QR code and host code. A guest scans the code or types it in, describes the problem with photos, and your team gets the job straight away." },
  { key: "cleaning", label: "Cleaning", title: "Cleans book themselves", text: "Every check-out books the clean. Your cleaner gets the job, the checklist and the timings, and you see it done with photos." },
  { key: "best", label: "Best Bookings", title: "The right duplicate, every time", text: "List one home several times to get more bookings? Best Bookings looks at all the duplicates of the same property and places each booking in the best one, so stays fit together and nothing clashes." },
  { key: "exchange", label: "Host Connect", title: "Never turn a booking away", text: "Pass bookings you can't take to trusted TrustiHost hosts in the same area and earn a referral fee. Got free dates? Find bookings other hosts need to pass on." },
  { key: "onboarding", label: "Onboarding", title: "Take on a property with nothing missed", text: "Taking on a rent-to-rent or managing for a landlord or agent? Send them one form for everything you need: keys, bins, parking, house rules and every safety certificate, with reminders before anything runs out." },
  { key: "agent", label: "Trusti Agent", title: "Better listings, without the busywork", text: "Trusti Agent looks at your listing photos, suggests the best order and the strongest cover photo, and writes the captions. You approve before anything changes on your listing." },
  { key: "direct", label: "Direct bookings", title: "Your own booking website", text: "Guests book direct, sign your rental agreement and pay by card. No commission." },
] as const;
type Key = (typeof TABS)[number]["key"];

export default function FeatureTabs() {
  const [tab, setTab] = useState<Key>("calendar");
  const t = TABS.find((x) => x.key === tab)!;
  return (
    <section className="ed-sec ft" id="solutions" aria-labelledby="ft-h">
      <div className="ed-wrap">
        <div className="ft-card">
          <div className="ft-tabs" role="tablist" aria-label="What TrustiHost does">
            {TABS.map((x) => <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)}>{x.label}</button>)}
          </div>
          <h2 id="ft-h">{t.title}</h2>
          <p className="ft-text">{t.text}</p>
          <div className={`ft-screen${tab === "exchange" ? " bare" : ""}`} role="tabpanel">
            {tab === "calendar" && <CalendarMock />}
            {tab === "inbox" && <InboxMock />}
            {tab === "whatsapp" && <WhatsAppMock />}
            {tab === "exchange" && <ExchangeDemo />}
            {tab === "cleaning" && <CleaningMock />}
            {tab === "maintenance" && <MaintenanceMock />}
            {tab === "direct" && <DirectMock />}
            {tab === "best" && <BestMock />}
            {tab === "onboarding" && <OnboardingMock />}
            {tab === "agent" && <AgentMock />}
          </div>
          <div className="ft-cta"><a href="/signup" className="ed-btn">Get started</a><a href="#demo" className="ft-link">Book a demo →</a></div>
        </div>
      </div>
    </section>
  );
}

const DAYS = ["Mon 9", "Tue 10", "Wed 11", "Thu 12", "Fri 13", "Sat 14", "Sun 15"];
function CalendarMock() {
  const homes: { name: string; stays: { from: number; len: number; site: string; guest: string }[] }[] = [
    { name: "Brentford · 2 bed", stays: [{ from: 0, len: 3, site: "air", guest: "Sophie M." }, { from: 4, len: 3, site: "bdc", guest: "Daniel K." }] },
    { name: "Ealing · 1 bed", stays: [{ from: 1, len: 2, site: "vrbo", guest: "Priya S." }, { from: 3, len: 4, site: "air", guest: "Tom H." }] },
    { name: "Chiswick · 3 bed", stays: [{ from: 0, len: 2, site: "direct", guest: "Amara O." }, { from: 5, len: 2, site: "bdc", guest: "Lukas W." }] },
  ];
  return (
    <div className="ftm">
      <div className="ftm-cal" style={{ gridTemplateColumns: `120px repeat(${DAYS.length}, 1fr)` }}>
        <span />{DAYS.map((d) => <small key={d}>{d}</small>)}
        {homes.map((h) => (
          <div key={h.name} className="ftm-cal-row" style={{ gridColumn: `1 / -1`, gridTemplateColumns: `120px repeat(${DAYS.length}, 1fr)` }}>
            <b>{h.name}</b>
            {h.stays.map((s) => <span key={s.guest} className={`ftm-stay ${s.site}`} style={{ gridColumn: `${s.from + 2} / span ${s.len}` }}>{s.guest}</span>)}
          </div>
        ))}
      </div>
      <div className="ftm-legend"><span className="air">Airbnb</span><span className="bdc">Booking.com</span><span className="vrbo">Vrbo</span><span className="exp">Expedia</span><span className="direct">Your website</span><span className="ftm-sync">● All in sync · 2 min ago</span></div>
    </div>
  );
}

function WhatsAppMock() {
  return (
    <div className="ftm ftm-wa">
      <div className="ftm-wa-head"><span className="ftm-dot wa" /><b>Amara O.</b><small>WhatsApp · Chiswick · arriving today</small></div>
      <p className="in">Hi, we&apos;re running about an hour late. Is that ok?</p>
      <p className="out">No problem at all, Amara. Self check-in works any time, and the code is in your booking details. Safe travels!</p>
      <p className="in">Perfect, thank you 🙏</p>
      <div className="ftm-reply">Reply on WhatsApp…</div>
    </div>
  );
}

function InboxMock() {
  const rows = [
    { name: "Sophie M.", site: "air", siteName: "Airbnb", text: "What time can we check in on Friday?", time: "2m", on: true },
    { name: "Daniel K.", site: "bdc", siteName: "Booking.com", text: "Is there parking near the flat?", time: "14m" },
    { name: "Priya S.", site: "vrbo", siteName: "Vrbo", text: "Thank you, we loved it!", time: "1h" },
  ];
  return (
    <div className="ftm ftm-inbox">
      <ul>{rows.map((r) => <li key={r.name} className={r.on ? "on" : ""}><span className={`ftm-dot ${r.site}`} /><span className="grow"><b>{r.name}</b><small>{r.siteName} · {r.text}</small></span><small>{r.time}</small></li>)}</ul>
      <div className="ftm-thread">
        <small className="ftm-muted">Sophie M. · Brentford · Fri 13 – Mon 16</small>
        <p className="in">Hi! What time can we check in on Friday?</p>
        <p className="out">Hi Sophie, check-in is from 3pm. I&apos;ll send the door code the morning you arrive.</p>
        <div className="ftm-reply">Type a reply…</div>
      </div>
    </div>
  );
}

function CleaningMock() {
  const jobs = [
    { home: "Brentford · 2 bed", time: "11:00 – 14:00", who: "Maria", done: 8, of: 12 },
    { home: "Ealing · 1 bed", time: "10:00 – 12:00", who: "Kevin", done: 12, of: 12 },
    { home: "Chiswick · 3 bed", time: "12:00 – 15:00", who: "Maria", done: 0, of: 14 },
  ];
  return (
    <div className="ftm">
      <small className="ftm-muted">Today&apos;s cleans · 3 check-outs</small>
      <ul className="ftm-list">{jobs.map((j) => (
        <li key={j.home}><span className="grow"><b>{j.home}</b><small>{j.time} · {j.who}</small></span>
          <span className="ftm-prog"><i style={{ width: `${(j.done / j.of) * 100}%` }} /></span>
          <span className={`ftm-pill ${j.done === j.of ? "green" : j.done ? "amber" : ""}`}>{j.done === j.of ? "Done" : j.done ? `${j.done}/${j.of}` : "Booked"}</span></li>
      ))}</ul>
    </div>
  );
}

function MaintenanceMock() {
  return (
    <div className="ftm ftm-direct">
      <div className="ftm-book">
        <small className="ftm-muted">What the guest sees</small>
        <b>Report a problem</b>
        <div className="ftm-code"><span className="ftm-qr" aria-hidden="true" /><span><small>Scan the QR code in the home, or enter the host code</small><b>EAL-1042</b></span></div>
        <div className="ftm-input">The shower isn&apos;t draining</div>
        <div className="ftm-photos"><span /><span /></div>
        <span className="ftm-pay">Send to the host</span>
      </div>
      <div className="ftm-job">
        <div className="ftm-job-top"><span className="ftm-pill amber">New job</span><small>Ealing · 1 bed · 9:42</small></div>
        <b>Shower isn&apos;t draining</b>
        <small className="ftm-muted">From the guest, with 2 photos</small>
        <ol className="ftm-steps v">
          <li className="done">Guest reports it</li>
          <li className="done">Kevin is assigned</li>
          <li className="now">On the way · 10:15</li>
          <li>Fixed, guest told</li>
        </ol>
      </div>
    </div>
  );
}

function BestMock() {
  const dup = [
    { name: "London Bridge · Airbnb A", stays: [{ from: 0, len: 2 }, { from: 2, len: 3 }], new: { from: 5, len: 2 } },
    { name: "London Bridge · Airbnb B", stays: [{ from: 1, len: 4 }], new: null },
    { name: "London Bridge · Booking.com", stays: [{ from: 3, len: 2 }], new: null },
    { name: "London Bridge · Vrbo", stays: [], new: null },
  ];
  return (
    <div className="ftm">
      <small className="ftm-muted">London Bridge · 2 bed · one home, listed 4 times</small>
      <div className="ftm-cal" style={{ gridTemplateColumns: `150px repeat(${DAYS.length}, 1fr)` }}>
        <span />{DAYS.map((d) => <small key={d}>{d}</small>)}
        {dup.map((h) => (
          <div key={h.name} className="ftm-cal-row" style={{ gridColumn: "1 / -1", gridTemplateColumns: `150px repeat(${DAYS.length}, 1fr)` }}>
            <b>{h.name}</b>
            {h.stays.map((st, i) => <span key={i} className="ftm-stay direct" style={{ gridColumn: `${st.from + 2} / span ${st.len}`, opacity: .55 }}>Booked</span>)}
            {h.new && <span className="ftm-stay best" style={{ gridColumn: `${h.new.from + 2} / span ${h.new.len}` }}>New · best fit</span>}
          </div>
        ))}
      </div>
      <div className="ftm-best"><b>New booking: Sat 14 – Mon 16</b><span>Placed on <b>Airbnb A</b>: it follows straight on from the last stay, so there&apos;s no empty night and one clean covers it.</span></div>
    </div>
  );
}

function DirectMock() {
  return (
    <div className="ftm ftm-direct">
      <div className="ftm-site"><small className="ftm-muted">yourhomes.co.uk</small><b>Chiswick Garden House</b><small>3 bed · sleeps 6 · garden · parking</small></div>
      <div className="ftm-book">
        <div className="ftm-dates"><span><small>Check in</small><b>Fri 13 Feb</b></span><span><small>Check out</small><b>Sun 15 Feb</b></span></div>
        <div className="ftm-line"><span>2 nights</span><span>£380</span></div>
        <div className="ftm-line"><span>Cleaning</span><span>£40</span></div>
        <div className="ftm-line total"><span>Total</span><span>£420</span></div>
        <div className="ftm-check">✓ Rental agreement signed</div>
        <span className="ftm-pay">Pay £420 by card</span>
      </div>
    </div>
  );
}

function OnboardingMock() {
  const items: [string, string, "done" | "warn" | "todo"][] = [
    ["Where the keys are", "Key safe by the front door · code shared", "done"],
    ["Bins", "Collected Tuesdays · bin store at the side", "done"],
    ["Parking", "1 permit space · bay 14", "done"],
    ["Gas safety certificate", "Uploaded · runs out 3 Mar 2027", "warn"],
    ["Electrical safety (EICR)", "Uploaded · valid to 2030", "done"],
    ["EPC", "Rating C · uploaded", "done"],
    ["Smoke and CO alarms", "Waiting for the landlord", "todo"],
  ];
  return (
    <div className="ftm ftm-direct">
      <div className="ftm-book">
        <small className="ftm-muted">Sent to the landlord · 14 Elm Road, Ealing</small>
        <b>Property onboarding · rent-to-rent</b>
        <span className="ftm-prog wide"><i style={{ width: "86%" }} /></span>
        <small>6 of 7 done</small>
      </div>
      <ul className="ftm-list">{items.map(([t, d, st]) => (
        <li key={t}><span className={`ftm-tick ${st}`} aria-hidden="true">{st === "done" ? "✓" : st === "warn" ? "!" : ""}</span><span className="grow"><b>{t}</b><small>{d}</small></span>{st === "warn" && <span className="ftm-pill amber">Reminder set</span>}</li>
      ))}</ul>
    </div>
  );
}

function AgentMock() {
  const photos = [
    { label: "Living room", tone: "#c9b8a6", caption: "Bright living room with a corner sofa and smart TV" },
    { label: "Bedroom", tone: "#b7c4cf", caption: "King-size bedroom with blackout blinds" },
    { label: "Kitchen", tone: "#cfc7b2", caption: "Full kitchen with dishwasher and coffee machine" },
    { label: "Bathroom", tone: "#bfd1cb", caption: "Walk-in rain shower" },
  ];
  return (
    <div className="ftm">
      <div className="ftm-best"><b>Trusti Agent · 4 suggestions for Brentford · 2 bed</b><span>Move the living room to the cover: it&apos;s the brightest, widest photo. Captions written for every photo.</span></div>
      <div className="ftm-photogrid">
        {photos.map((p, i) => (
          <figure key={p.label}><span style={{ background: `linear-gradient(135deg, ${p.tone}, #f5f3ee)` }}>{i === 0 && <em>Cover</em>}<i>{i + 1}</i></span><figcaption>{p.caption}</figcaption></figure>
        ))}
      </div>
      <div className="ftm-agent-actions"><span className="ftm-pay">Approve and update listing</span><span className="ftm-reply">Change something…</span></div>
    </div>
  );
}

export { CalendarMock, WhatsAppMock, InboxMock, CleaningMock, MaintenanceMock, BestMock, DirectMock, OnboardingMock, AgentMock };
