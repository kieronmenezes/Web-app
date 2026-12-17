"use client";

import { useEffect, useState } from "react";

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
  { host: "Shoreditch Stays", rating: "4.9", home: "2-bed apartment, Shoreditch", meta: "0.8 mi · Self check-in", price: 360 },
  { host: "Angel Homes", rating: "4.8", home: "3-bed house, Islington", meta: "1.2 mi · Parking", price: 395 },
  { host: "East End Lets", rating: "4.7", home: "2-bed flat, Hackney", meta: "2.1 mi · Workspace", price: 340 },
];
/** Pretend bookings other London hosts have passed on. */
const MARKET = [
  { area: "Camden · NW1", dates: "Sat 21 – Mon 23 Mar", n: 2, guests: 3, beds: 2, fee: 15, reason: "Double booked", needs: "Pets allowed", host: "Regent Lets", rating: "4.8", budget: 420 },
  { area: "Greenwich · SE10", dates: "Fri 3 – Sun 5 Apr", n: 2, guests: 2, beds: 1, fee: 10, reason: "Home under repair", needs: "", host: "River Homes", rating: "4.9", budget: 260 },
  { area: "Canary Wharf · E14", dates: "Mon 9 – Fri 13 Mar", n: 4, guests: 4, beds: 2, fee: 10, reason: "Overbooked", needs: "Workspace", host: "Dockside Living", rating: "4.7", budget: 780 },
  { area: "Kensington · W8", dates: "Thu 26 – Sun 29 Mar", n: 3, guests: 5, beds: 3, fee: 20, reason: "More demand than homes", needs: "Lift", host: "Garden Square Stays", rating: "5.0", budget: 1150 },
  { area: "Wembley · HA9", dates: "Sat 18 – Sun 19 Apr", n: 1, guests: 6, beds: 3, fee: 15, reason: "Event weekend, sold out", needs: "Parking", host: "Stadium Stays", rating: "4.6", budget: 340 },
  { area: "Brixton · SW2", dates: "Fri 20 – Sun 22 Mar", n: 2, guests: 2, beds: 1, fee: 10, reason: "Owner staying", needs: "", host: "South Side Homes", rating: "4.8", budget: 230 },
  { area: "Stratford · E15", dates: "Tue 7 – Thu 9 Apr", n: 2, guests: 4, beds: 2, fee: 5, reason: "Double booked", needs: "Cot", host: "Olympic Park Lets", rating: "4.7", budget: 300 },
  { area: "Paddington · W2", dates: "Wed 1 – Sat 4 Apr", n: 3, guests: 3, beds: 2, fee: 10, reason: "Overbooked", needs: "Step-free access", host: "Little Venice Stays", rating: "4.9", budget: 540 },
];
const MY_HOMES = ["Brentford – 2 bed, sleeps 5", "Ealing – 1 bed, sleeps 2", "Chiswick – 3 bed, sleeps 6"];
type Tab = "find" | "pass" | "offers" | "profile";
type Pass = "list" | "form" | "waiting" | "sheet" | "guest" | "done";
type Take = { i: number; step: "detail" | "sent" | "won" } | null;

/** A pretend copy of the Host Connect screen in the TrustiHost portal, with made-up London hosts. Nothing is sent anywhere. */
export function ExchangeDemo() {
  const [tab, setTab] = useState<Tab>("find");
  const [area, setArea] = useState("All London");
  const [take, setTake] = useState<Take>(null);
  const [home, setHome] = useState(0);
  const [price, setPrice] = useState<number | null>(null);
  const [mine, setMine] = useState<{ area: string; dates: string; status: "pending" | "won" }[]>([]);
  // passing a booking on
  const [pass, setPass] = useState<Pass>("list");
  const [form, setForm] = useState({ area: "Central London · W1", dates: "Fri 13 – Sun 15 Feb", guests: 4, reason: "Double booked across listings", fee: 10 });
  const [arrived, setArrived] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const chosen = pick == null ? null : OFFERS[pick];
  useEffect(() => { // offers trickle in after posting
    if (pass !== "waiting") return;
    if (arrived >= OFFERS.length) { const t = setTimeout(() => setPass("sheet"), 700); return () => clearTimeout(t); }
    const t = setTimeout(() => setArrived((n) => n + 1), 900);
    return () => clearTimeout(t);
  }, [pass, arrived]);

  const list = MARKET.filter((m) => area === "All London" || (area === "North" ? /NW|HA|W2/.test(m.area) : area === "East" ? /E1|E14|E15|SE/.test(m.area) : /W8|SW/.test(m.area)));
  const b = take ? MARKET[take.i] : null;

  return (
    <figure className="bxp" aria-label="Demo of Host Connect in the TrustiHost portal">
      <div className="bxp-chrome"><i /><i /><i /><span>app.trustihost.com/connect</span><em>Demo</em></div>
      <div className="bxp-app">
        <div className="bxp-head"><b>Host Connect</b><span className="bxp-me">★ 4.9 · Your Host Ltd</span></div>
        <nav className="bxp-tabs">
          {([["find", "Find bookings"], ["pass", "Pass on"], ["offers", `My offers${mine.length ? ` (${mine.length})` : ""}`], ["profile", "Profile"]] as [Tab, string][]).map(([k, l]) => (
            <button key={k} type="button" aria-selected={tab === k} onClick={() => { setTab(k); setTake(null); }}>{l}</button>
          ))}
        </nav>

        {/* ---------- find bookings other hosts can't take ---------- */}
        {tab === "find" && !take && (
          <div className="bxp-body">
            <div className="bxp-chips">{["All London", "North", "East", "West & South"].map((x) => <button key={x} type="button" aria-pressed={area === x} onClick={() => setArea(x)}>{x}</button>)}</div>
            <small className="bxp-hint">{list.length} bookings hosts can&apos;t take · tap one to offer a home</small>
            <div className="bxp-scroll">
              {list.map((m) => { const i = MARKET.indexOf(m); const done = mine.find((x) => x.area === m.area); return (
                <button type="button" key={m.area} className="bxp-row" onClick={() => { setTake({ i, step: "detail" }); setPrice(m.budget); setHome(0); }}>
                  <span className="grow"><b>{m.area}</b><small>{m.dates} · {m.n} night{m.n > 1 ? "s" : ""}</small><small>{m.guests} guests · {m.beds} bed{m.needs ? ` · ${m.needs}` : ""}</small></span>
                  <span className="bxp-side">{done ? <span className="bxp-pill blue">Offer sent</span> : <span className="bxp-pill amber">{m.fee}% fee</span>}<small>~£{m.budget}</small></span><span aria-hidden="true">›</span>
                </button>); })}
            </div>
          </div>
        )}
        {tab === "find" && take && b && take.step === "detail" && (
          <div className="bxp-body">
            <button type="button" className="bxp-back" onClick={() => setTake(null)}>‹ All bookings</button>
            <b>{b.area}</b>
            <small className="bxp-muted">{b.dates} · {b.n} night{b.n > 1 ? "s" : ""} · {b.guests} guests · {b.beds} bed{b.needs ? ` · needs ${b.needs.toLowerCase()}` : ""}</small>
            <div className="bxp-row static"><span className="grow"><small>Passed on by</small><b>{b.host} · ★ {b.rating}</b><small>Why: {b.reason}. Guest&apos;s name stays private until they confirm.</small></span></div>
            <label className="bxp-field"><span>Offer one of your homes</span>
              <select value={home} onChange={(e) => setHome(Number(e.target.value))}>{MY_HOMES.map((h, i) => <option key={h} value={i}>{h}</option>)}</select></label>
            <label className="bxp-field"><span>Your price for the stay</span>
              <span className="bxp-money">£<input type="number" value={price ?? ""} onChange={(e) => setPrice(Number(e.target.value) || 0)} /></span></label>
            <small className="bxp-muted">You&apos;d pay {b.host} a {b.fee}% referral fee (£{((price ?? 0) * b.fee / 100).toFixed(2)}) after check-out. You keep £{((price ?? 0) * (100 - b.fee) / 100).toFixed(2)}.</small>
            <button type="button" className="bxp-btn" onClick={() => { setTake({ ...take, step: "sent" }); setMine((m) => [...m.filter((x) => x.area !== b.area), { area: b.area, dates: b.dates, status: "pending" }]); }}>Send offer</button>
          </div>
        )}
        {tab === "find" && take && b && take.step === "sent" && (
          <div className="bxp-body">
            <span className="bxp-pill blue">Offer sent</span>
            <p className="bxp-ok">{b.host} can now see your offer: {MY_HOMES[home]} for £{price}. Your contact details stay hidden.</p>
            <button type="button" className="bxp-btn" onClick={() => { setTake({ ...take, step: "won" }); setMine((m) => m.map((x) => x.area === b.area ? { ...x, status: "won" } : x)); }}>Skip ahead: the guest picks you</button>
            <button type="button" className="bxp-back" onClick={() => setTake(null)}>‹ Back to bookings</button>
          </div>
        )}
        {tab === "find" && take && b && take.step === "won" && (
          <div className="bxp-body">
            <span className="bxp-pill green">Guest confirmed</span>
            <p className="bxp-ok">🎉 {b.dates} is now booked into <b>{MY_HOMES[home].split(" –")[0]}</b> in your TrustiHost calendar, and the guest&apos;s details are in your inbox.</p>
            <div className="bxp-earn"><span>Your income</span><b>£{((price ?? 0) * (100 - b.fee) / 100).toFixed(2)}</b></div>
            <button type="button" className="bxp-back" onClick={() => setTake(null)}>‹ Find more bookings</button>
          </div>
        )}

        {/* ---------- pass on a booking you can't take ---------- */}
        {tab === "pass" && pass === "list" && (
          <div className="bxp-body">
            <small className="bxp-muted">Double booked, overbooked or a home out of action? Pass the booking on instead of cancelling.</small>
            <button type="button" className="bxp-btn" onClick={() => setPass("form")}>+ Pass on a booking</button>
            <div className="bxp-empty"><small>Nothing passed on yet. Try it.</small></div>
          </div>
        )}
        {tab === "pass" && pass === "form" && (
          <div className="bxp-body">
            <button type="button" className="bxp-back" onClick={() => setPass("list")}>‹ Back</button>
            <b>Pass on a booking</b>
            <label className="bxp-field"><span>Area</span><input value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} /></label>
            <label className="bxp-field"><span>Dates</span><input value={form.dates} onChange={(e) => setForm({ ...form, dates: e.target.value })} /></label>
            <label className="bxp-field"><span>Guests</span><input type="number" min={1} value={form.guests} onChange={(e) => setForm({ ...form, guests: Number(e.target.value) || 1 })} /></label>
            <label className="bxp-field"><span>Why</span><select value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}>{["Double booked across listings", "Overbooked", "More demand than homes", "Home unavailable (repairs, owner stay)"].map((r) => <option key={r}>{r}</option>)}</select></label>
            <label className="bxp-fee"><span>Your referral fee <b>{form.fee}%</b></span><input type="range" min={0} max={20} step={5} value={form.fee} onChange={(e) => setForm({ ...form, fee: Number(e.target.value) })} /></label>
            <small className="bxp-muted">Hosts see the area, dates and guests. Never the guest&apos;s name or contact details.</small>
            <button type="button" className="bxp-btn" onClick={() => { setArrived(0); setPick(null); setPass("waiting"); }}>Post to Host Connect</button>
          </div>
        )}
        {tab === "pass" && (pass === "waiting" || pass === "sheet") && (
          <div className="bxp-body">
            <b>{form.area}</b><small className="bxp-muted">{form.dates} · {form.guests} guests · {form.reason}</small>
            {pass === "waiting" ? <small className="bxp-hint">Live · hosts nearby are being told… {arrived} offer{arrived === 1 ? "" : "s"} so far</small> : <small className="bxp-hint">Choose a home for your guest</small>}
            <div className="bxp-offers">
              {OFFERS.slice(0, pass === "waiting" ? arrived : OFFERS.length).map((o, i) => (
                <button type="button" key={o.host} className={`bxp-offer bxp-in${pick === i ? " on" : ""}`} disabled={pass === "waiting"} onClick={() => setPick(i)} aria-pressed={pick === i}>
                  <span className="grow"><b>{o.home}</b><small>{o.host} · ★ {o.rating} · {o.meta}</small></span><em>£{o.price}</em>
                </button>
              ))}
            </div>
            {pass === "sheet" && <>
              {chosen && <small className="bxp-muted">You earn £{(chosen.price * form.fee / 100).toFixed(2)} ({form.fee}%) after check-out.</small>}
              <button type="button" className="bxp-btn" disabled={!chosen} onClick={() => setPass("guest")}>{chosen ? "Accept and ask the guest" : "Choose a home first"}</button>
            </>}
          </div>
        )}
        {tab === "pass" && pass === "guest" && chosen && (
          <div className="bxp-body">
            <span className="bxp-pill blue">Waiting for the guest</span>
            <small className="bxp-muted">Your guest gets a private link. This is what they see:</small>
            <div className="bxp-guest">
              <small>TrustiHost · for your guest</small>
              <b>Your stay has a new home</b>
              <span>{chosen.home} · {form.dates} · £{chosen.price} in total. Same dates, same or better standard.</span>
              <button type="button" className="bxp-btn" onClick={() => setPass("done")}>Confirm my stay</button>
            </div>
          </div>
        )}
        {tab === "pass" && pass === "done" && chosen && (
          <div className="bxp-body">
            <span className="bxp-pill green">Guest confirmed</span>
            <p className="bxp-ok">✓ The stay is now in {chosen.host}&apos;s calendar. Your guest&apos;s details went to them only, and nobody cancelled on anyone.</p>
            <div className="bxp-earn"><span>Referral fee due after check-out</span><b>£{(chosen.price * form.fee / 100).toFixed(2)}</b></div>
            <button type="button" className="bxp-back" onClick={() => setPass("list")}>↺ Try it again</button>
          </div>
        )}

        {tab === "offers" && (
          <div className="bxp-body">
            {mine.length ? mine.map((m) => (
              <div key={m.area} className="bxp-row static"><span className="grow"><b>{m.area}</b><small>{m.dates}</small></span><span className={`bxp-pill ${m.status === "won" ? "green" : "blue"}`}>{m.status === "won" ? "Guest confirmed" : "Offer sent"}</span></div>
            )) : <div className="bxp-empty"><b>No offers yet</b><small>Open Find bookings and offer one of your homes.</small></div>}
          </div>
        )}
        {tab === "profile" && (
          <div className="bxp-body">
            <div className="bxp-row static"><span className="grow"><b>Your Host Ltd</b><small>West London · Serviced accommodation · 3 homes</small></span><span className="bxp-pill green">★ 4.9</span></div>
            <div className="bxp-stats"><span><b>12</b><small>bookings taken</small></span><span><b>5</b><small>passed on</small></span><span><b>£1,840</b><small>earned</small></span></div>
            <small className="bxp-muted">Other hosts only see your trading name, areas and rating. Never your phone, email or address.</small>
          </div>
        )}
      </div>
    </figure>
  );
}
