"use client";

import { useState } from "react";

/** Home page: what the Booking Exchange (Host Connect) is, in four steps and one example. Preview only for now. */
export default function BookingExchange() {
  const steps = [
    { n: "1", title: "Post the booking you can't take", text: "Double booked, overbooked or the home's out of action? Add the dates, guests and anything they need." },
    { n: "2", title: "Hosts nearby offer a home", text: "Other TrustiHost hosts with space send an offer: their home, photos and price." },
    { n: "3", title: "Your guest picks and confirms", text: "You choose the best offer and your guest confirms the new stay in one tap." },
    { n: "4", title: "You earn a referral fee", text: "You set the fee, up to 20%. It's paid after the guest checks out." },
  ];
  return (
    <section className="ed-sec bx" id="booking-exchange" aria-labelledby="bx-h">
      <div className="ed-wrap">
        <div className="bx-head">
          <span className="bx-new">New</span>
          <h2 id="bx-h">Booking Exchange</h2>
          <p className="ed-lede">Can&apos;t take a booking? Pass it to a trusted host nearby, keep your guest happy, and earn from it.</p>
        </div>

        <div className="bx-grid">
          <ol className="bx-steps">
            {steps.map((s) => (
              <li key={s.n}><span className="bx-n" aria-hidden="true">{s.n}</span><div><b>{s.title}</b><span>{s.text}</span></div></li>
            ))}
          </ol>

          <ExchangeDemo />
        </div>

        <ul className="bx-trust">
          <li>🔒 Phone numbers and emails stay hidden, so nobody takes it off the platform</li>
          <li>⭐ Every host is rated by the hosts they&apos;ve worked with</li>
          <li>🤝 Same standard of home or better, at the price quoted</li>
        </ul>
      </div>
    </section>
  );
}

const OFFERS = [
  { host: "Shoreditch Stays", rating: "4.9", home: "2-bed apartment, Shoreditch", meta: "0.8 miles · Self check-in", price: 360 },
  { host: "Angel Homes", rating: "4.8", home: "3-bed house, Islington", meta: "1.2 miles · Parking", price: 395 },
  { host: "East End Lets", rating: "4.7", home: "2-bed flat, Hackney", meta: "2.1 miles · Workspace", price: 340 },
];
type Tab = "find" | "pass" | "offers" | "profile";

/** A pretend copy of the Booking Exchange screen in the TrustiHost portal. Tap through it; nothing is sent anywhere. */
function ExchangeDemo() {
  const [tab, setTab] = useState<Tab>("pass");
  const [view, setView] = useState<"list" | "sheet" | "guest" | "done">("list");
  const [pick, setPick] = useState<number | null>(null);
  const [fee, setFee] = useState(10);
  const chosen = pick == null ? null : OFFERS[pick];
  const status = view === "done" ? ["green", "Guest confirmed"] : view === "guest" ? ["blue", "Waiting for the guest"] : ["amber", "3 offers"];
  const reset = () => { setView("list"); setPick(null); };
  return (
    <figure className="bxp" aria-label="Demo of the Booking Exchange screen in the TrustiHost portal">
      <div className="bxp-chrome"><i /><i /><i /><span>app.trustihost.com/exchange</span><em>Demo</em></div>
      <div className="bxp-app">
        <div className="bxp-head"><b>Booking Exchange</b><span className="bxp-me">★ 4.9 · You</span></div>
        <nav className="bxp-tabs">
          {([["find", "Find bookings"], ["pass", "Pass on"], ["offers", "My offers"], ["profile", "Profile"]] as [Tab, string][]).map(([k, l]) => (
            <button key={k} type="button" aria-selected={tab === k} onClick={() => { setTab(k); }}>{l}</button>
          ))}
        </nav>

        {tab === "find" && (
          <div className="bxp-body">
            <small className="bxp-muted">Bookings other hosts near you can&apos;t take</small>
            <div className="bxp-row static"><span className="grow"><b>Camden · NW1</b><small>Sat 21 – Mon 23 Mar · 3 guests · 2 bed</small></span><span className="bxp-pill amber">15% fee</span></div>
            <div className="bxp-row static"><span className="grow"><b>Greenwich · SE10</b><small>Fri 3 – Sun 5 Apr · 2 guests · 1 bed</small></span><span className="bxp-pill amber">10% fee</span></div>
            <small className="bxp-muted">Have a free home? Send an offer and the guest could land in your calendar.</small>
          </div>
        )}
        {tab === "offers" && <div className="bxp-body"><div className="bxp-empty"><b>No offers yet</b><small>Find a booking your homes are free for and send an offer.</small></div></div>}
        {tab === "profile" && (
          <div className="bxp-body">
            <div className="bxp-row static"><span className="grow"><b>Your Host Ltd</b><small>Central London · Serviced accommodation</small></span><span className="bxp-pill green">★ 4.9</span></div>
            <small className="bxp-muted">Other hosts only see your trading name, areas and rating. Never your phone, email or address.</small>
          </div>
        )}

        {tab === "pass" && view === "list" && (
          <div className="bxp-body">
            <div className="bxp-bar"><small className="bxp-muted grow">Bookings you&apos;ve passed on</small><span className="bxp-btn small">+ Pass on a booking</span></div>
            <button type="button" className="bxp-row" onClick={() => setView("sheet")}>
              <span className="grow"><b>Central London · W1 <i className="bxp-ref">BX-2041</i></b><small>Fri 13 – Sun 15 Feb · 2 nights</small><small>4 guests · 2 bed · needs parking</small></span>
              <span className="bxp-side"><span className={`bxp-pill ${status[0]}`}>{status[1]}</span><small>from £340</small></span><span aria-hidden="true">›</span>
            </button>
            <small className="bxp-hint">Tap the booking to see the offers</small>
          </div>
        )}

        {tab === "pass" && view === "sheet" && (
          <div className="bxp-body">
            <button type="button" className="bxp-back" onClick={() => setView("list")}>‹ Back</button>
            <b>Central London · W1</b><small className="bxp-muted">Fri 13 – Sun 15 Feb · Double booked across listings</small>
            <small className="bxp-hint">Choose a home for your guest</small>
            <div className="bxp-offers">
              {OFFERS.map((o, i) => (
                <button type="button" key={o.host} className={`bxp-offer${pick === i ? " on" : ""}`} onClick={() => setPick(i)} aria-pressed={pick === i}>
                  <span className="grow"><b>{o.home}</b><small>{o.host} · ★ {o.rating} · {o.meta}</small></span><em>£{o.price}</em>
                </button>
              ))}
            </div>
            <label className="bxp-fee"><span>Referral fee <b>{fee}%</b>{chosen ? ` · £${(chosen.price * fee / 100).toFixed(2)}` : ""}</span>
              <input type="range" min={0} max={20} step={5} value={fee} onChange={(e) => setFee(Number(e.target.value))} /></label>
            <button type="button" className="bxp-btn" disabled={!chosen} onClick={() => setView("guest")}>{chosen ? "Accept and ask the guest" : "Choose a home first"}</button>
          </div>
        )}

        {tab === "pass" && view === "guest" && chosen && (
          <div className="bxp-body">
            <span className="bxp-pill blue">Waiting for the guest</span>
            <small className="bxp-muted">We&apos;ve made your guest a private link. Here&apos;s what they see:</small>
            <div className="bxp-guest">
              <small>TrustiHost · for your guest</small>
              <b>Your stay has a new home</b>
              <span>{chosen.home} · Fri 13 – Sun 15 Feb · £{chosen.price} in total</span>
              <button type="button" className="bxp-btn" onClick={() => setView("done")}>Confirm my stay</button>
            </div>
          </div>
        )}

        {tab === "pass" && view === "done" && chosen && (
          <div className="bxp-body">
            <span className="bxp-pill green">Guest confirmed</span>
            <p className="bxp-ok">✓ The stay is in {chosen.host}&apos;s calendar. Your guest&apos;s details went to them only.</p>
            <div className="bxp-earn"><span>Referral fee due after check-out ({fee}%)</span><b>£{(chosen.price * fee / 100).toFixed(2)}</b></div>
            <button type="button" className="bxp-back" onClick={reset}>↺ Try it again</button>
          </div>
        )}
      </div>
    </figure>
  );
}
