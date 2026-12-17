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
  { home: "2-bed apartment, Shoreditch", meta: "★ 4.9 host · 0.8 miles", price: 360 },
  { home: "3-bed house, Islington", meta: "★ 4.8 host · 1.2 miles · Parking", price: 395 },
  { home: "2-bed flat, Hackney", meta: "★ 4.7 host · 2.1 miles", price: 340 },
];

/** A small, clickable walk-through of passing a booking on. Nothing is sent anywhere. */
function ExchangeDemo() {
  const [stage, setStage] = useState<"offers" | "guest" | "done">("offers");
  const [pick, setPick] = useState<number | null>(null);
  const [fee, setFee] = useState(10);
  const chosen = pick == null ? null : OFFERS[pick];
  const earn = chosen ? Math.round(chosen.price * fee) / 100 : 0;
  const pill = stage === "offers" ? ["amber", "Taking offers"] : stage === "guest" ? ["blue", "Waiting for the guest"] : ["green", "Guest confirmed"];
  return (
    <figure className="bx-card" aria-label="Try it: pass a booking to another host">
      <div className="bx-card-top"><span className={`bx-pill ${pill[0]}`}>{pill[1]}</span><small>Try it · demo</small></div>
      <b className="bx-stay">Fri 13 – Sun 15 Feb · 2 nights</b>
      <small className="bx-muted">4 guests · Central London · Needs parking</small>

      {stage === "offers" && (<>
        <small className="bx-hint">Tap an offer to choose it</small>
        <ul className="bx-offers">
          {OFFERS.map((o, i) => (
            <li key={o.home} className={pick === i ? "best" : ""}>
              <button type="button" onClick={() => setPick(i)} aria-pressed={pick === i}>
                <span><b>{o.home}</b><small>{o.meta}</small></span><em>£{o.price}</em>
              </button>
            </li>
          ))}
        </ul>
        <label className="bx-fee"><span>Your referral fee: <b>{fee}%</b></span>
          <input type="range" min={0} max={20} step={5} value={fee} onChange={(e) => setFee(Number(e.target.value))} />
        </label>
        <button type="button" className="ed-btn bx-go" disabled={!chosen} onClick={() => setStage("guest")}>{chosen ? "Send to my guest" : "Choose an offer first"}</button>
      </>)}

      {stage === "guest" && chosen && (<>
        <div className="bx-guest">
          <small>What your guest sees</small>
          <b>Your stay has a new home</b>
          <span>{chosen.home}, same dates, £{chosen.price} in total.</span>
          <button type="button" className="ed-btn bx-go" onClick={() => setStage("done")}>Confirm my stay</button>
        </div>
      </>)}

      {stage === "done" && chosen && (<>
        <p className="bx-done">✓ Your guest is booked into <b>{chosen.home}</b>. Their details now go to that host only.</p>
        <div className="bx-earn"><span>You earn ({fee}% referral fee)</span><b>£{earn.toFixed(2)}</b></div>
        <button type="button" className="bx-again" onClick={() => { setStage("offers"); setPick(null); }}>Try again</button>
      </>)}
    </figure>
  );
}
