"use client";

import { useEffect, useState } from "react";

/** Little looping product stories for the home page tiles. All names, numbers and places are made up. */
function useStep(count: number, ms: number) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setStep(count - 1); return; }
    const id = setInterval(() => setStep((s) => (s + 1) % count), ms);
    return () => clearInterval(id);
  }, [count, ms]);
  return step;
}

/* ---------- WhatsApp ---------- */
const WA = [
  { me: false, t: "Hi! We've just arrived 😊 What's the Wi-Fi password?", at: "14:02" },
  { me: true, t: "Welcome Sophie! It's on the fridge: TrustiStay26. Enjoy your stay 🙌", at: "14:03" },
  { me: false, t: "Perfect, thank you! Could we check out at 12 on Sunday?", at: "14:20" },
  { me: true, t: "Of course, 12pm is fine 👍", at: "14:21" },
];
export function WhatsAppDemo() {
  const step = useStep(6, 1500);
  return (
    <div className="hd-wa" aria-label="Example WhatsApp chat with a guest inside TrustiHost">
      <div className="hd-wa-team" data-on={step >= 5}>🧹 <b>Maria (cleaner):</b> Flat 3 is guest ready ✅</div>
      <div className="hd-wa-phone">
        <div className="hd-wa-head"><span className="hd-av">S</span><div><b>Sophie M.</b><small>Kensington Road · staying now</small></div><span className="hd-wa-badge">WhatsApp</span></div>
        <div className="hd-wa-body">
          {WA.map((m, i) => (
            <div key={i} className={`hd-wa-msg${m.me ? " me" : ""}`} data-on={step > i}>{m.t}<small>{m.at}{m.me ? " ✓✓" : ""}</small></div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- Cleaning ---------- */
const ROOMS = ["🎥 Video walkthrough", "🍳 Kitchen", "🛁 Bathrooms", "🛏️ Bedrooms", "🛋️ Living areas", "🧴 Restock supplies"];
export function CleaningDemo() {
  const step = useStep(ROOMS.length + 2, 900);
  const done = Math.min(step, ROOMS.length);
  return (
    <div className="hd-cl" aria-label="Example clean being completed room by room">
      <div className="hd-cl-head">
        <span className="hd-av pink">M</span>
        <div><b>Camden – Main</b><small>Maria · ready for 16:00 arrival</small></div>
        <span className="hd-cl-pct">{Math.round((done / ROOMS.length) * 100)}%</span>
      </div>
      <div className="hd-cl-bar"><i style={{ width: `${(done / ROOMS.length) * 100}%` }} /></div>
      <ul>{ROOMS.map((r, i) => <li key={r} data-on={i < done}><span className="hd-tick" />{r}{i === 0 && i < done && <em>1:42 video</em>}</li>)}</ul>
      <div className="hd-cl-done" data-on={step > ROOMS.length}>✨ Guest ready · video sent to you</div>
    </div>
  );
}

/* ---------- Maintenance ---------- */
const MT = ["A guest taps what's wrong.", "They get a safe quick fix first.", "Still broken? It's sent with photos.", "Your engineer is on the way."];
export function MaintenanceDemo() {
  const step = useStep(4, 1900);
  return (
    <div className="hd-mt" data-step={step} aria-label="Example: a guest reports no hot water and an engineer is booked">
      <div className="hd-mt-row">
        <div className="hd-mt-phone">
          <small className="hd-mt-top">Brentford Hotel · Room 2</small>
          {step === 0 && <><b>How can we help?</b><div className="hd-mt-grid">
            {[["📶", "Wi-Fi"], ["🔥", "Heating & hot water"], ["🚿", "Bathroom"], ["🔑", "Keys"]].map(([e, l]) => <span key={l} className={l.startsWith("Heating") ? "on" : ""}><i>{e}</i>{l}</span>)}
          </div></>}
          {step === 1 && <><b>Quick fix</b><p className="hd-mt-fix">🔥 Hold the red reset button on the boiler for 5 seconds, then wait a minute.</p><span className="hd-mt-btn ghost">That fixed it</span><span className="hd-mt-btn">Still not working</span></>}
          {step >= 2 && <><b>Sent to your host ✓</b><p className="hd-mt-fix">No hot water · 2 photos · English</p><div className="hd-mt-ph"><i>📷</i><i>📷</i></div><small className="hd-mt-live">● Live updates here</small></>}
        </div>
        <div className="hd-mt-alert" data-on={step >= 2}>
          <small>🔧 New report · just now</small>
          <b>No hot water</b>
          <span>Brentford Hotel · Room 2</span>
          <span className="hd-mt-eng" data-on={step >= 3}>👷 Dan (Gas Safe) · arriving 18:30</span>
        </div>
      </div>
      <p className="hd-cap"><span className="pd-n">{step + 1}/4</span> {MT[step]}</p>
    </div>
  );
}

/* ---------- Onboarding (rent-to-rent) ---------- */
const OB = ["Landlord's permission to sublet", "Gas Safety Certificate (CP12)", "Electrical safety report (EICR)", "Energy certificate · EPC C", "Smoke & CO alarms", "Buildings insurance"];
export function OnboardingDemo() {
  const step = useStep(OB.length + 2, 950);
  const done = Math.min(step, OB.length);
  const pct = Math.round((done / OB.length) * 100);
  return (
    <div className="hd-ob" aria-label="Example rent-to-rent onboarding: the landlord uploads every certificate">
      <div className="hd-ob-head">
        <div><span className="hd-ob-tag">Rent-to-rent</span><b>14 Elm Road, Ealing</b><small>Landlord: A. Patel · 3-year agreement</small></div>
        <div className="hd-ring" style={{ ["--p" as string]: pct }}><span>{pct}%</span></div>
      </div>
      <ul>{OB.map((o, i) => <li key={o} data-on={i < done}><span className="hd-tick" />{o}<em>{i < done ? "Uploaded" : "Waiting"}</em></li>)}</ul>
      <div className="hd-cl-done" data-on={step > OB.length}>🏡 Ready to list · reminders set before anything expires</div>
    </div>
  );
}

/* ---------- Trusti Agent ---------- */
const PHOTOS_BEFORE = [["🧾", "IMG_2041", "#e7e3f3"], ["🚿", "IMG_2052", "#dfeaf3"], ["🛏️", "IMG_2038", "#efe3ec"], ["🛋️", "IMG_2030", "#e6efe3"], ["🍳", "IMG_2047", "#f3ebe0"], ["🌿", "IMG_2060", "#e0f0ea"]];
const PHOTOS_AFTER = [["🛋️", "Bright living room with balcony", "linear-gradient(135deg,#ffb36b,#ff6f91)"], ["🍳", "Open kitchen, fully equipped", "linear-gradient(135deg,#ffd36b,#ff9f43)"], ["🛏️", "King bed, blackout blinds", "linear-gradient(135deg,#a78bfa,#6a3fd2)"], ["🚿", "Rain shower", "linear-gradient(135deg,#6fd3ff,#3b82f6)"], ["🌿", "Private roof terrace", "linear-gradient(135deg,#7be495,#22a06b)"], ["🧾", "Moved to the end", "linear-gradient(135deg,#cfcbe0,#a29bbd)"]];
const AG = ["Your photos, in whatever order you uploaded them.", "Trusti Agent picks the cover and the order…", "…and writes a clear caption for every photo.", "You approve. It's sent to Airbnb. Again in 2 weeks."];
export function AgentDemo() {
  const step = useStep(4, 2000);
  const after = step >= 2;
  const list = after ? PHOTOS_AFTER : PHOTOS_BEFORE;
  return (
    <div className="hd-ag" data-step={step} aria-label="Example: Trusti Agent reorders listing photos and writes captions">
      <div className="hd-ag-bar"><b>✨ Trusti Agent</b><span>{["32 photos", "Reviewing…", "Suggested order", "Sent to Airbnb ✓"][step]}</span></div>
      <div className={`hd-ag-grid${step === 1 ? " scan" : ""}`}>
        {list.map(([e, l, bg], i) => (
          <figure key={l} style={{ background: bg }} className={after && i === 0 ? "cover" : ""}>
            <i>{e}</i>{after && i === 0 && <span className="hd-ag-cover">★ Cover</span>}
            <figcaption>{l}</figcaption>
          </figure>
        ))}
      </div>
      <div className="hd-ag-cycle"><span>🔁 Every 2 weeks</span><span>Fresh order and captions</span><span>Shows Airbnb your listing is looked after</span></div>
      <p className="hd-cap"><span className="pd-n">{step + 1}/4</span> {AG[step]}</p>
    </div>
  );
}

/* ---------- Direct bookings: the host's own website ---------- */
export function DirectSiteDemo() {
  const step = useStep(3, 1800);
  return (
    <div className="hd-ds" data-step={step} aria-label="Example of a host's own booking website made with TrustiHost">
      <div className="hd-ds-browser">
        <div className="hd-ds-url"><i /><i /><i /><span>🔒 chiswickstays.co.uk</span></div>
        <div className="hd-ds-site">
          <div className="hd-ds-nav"><b>Chiswick Stays</b><span>Homes</span><span>About</span><span className="hd-ds-cta">Book direct</span></div>
          <div className="hd-ds-hero"><b>Riverside homes in West London</b><span>Book direct and save 15%</span></div>
          <div className="hd-ds-cards">
            {[["Garden House", "£190", "linear-gradient(135deg,#7be495,#22a06b)", "🌳"], ["River Loft", "£145", "linear-gradient(135deg,#6fd3ff,#3b82f6)", "🌊"], ["Mews Cottage", "£165", "linear-gradient(135deg,#ffb36b,#ff6f91)", "🏡"]].map(([n, p, bg, e]) => (
              <div key={n} className="hd-ds-card"><span style={{ background: bg }}>{e}</span><b>{n}</b><small>from {p} a night</small></div>
            ))}
          </div>
        </div>
      </div>
      <div className="hd-ds-book">
        <b>Garden House</b>
        <div className="hd-ds-dates"><span><small>Check in</small>Fri 13 Feb</span><span><small>Check out</small>Sun 15 Feb</span></div>
        <div className="hd-ds-line"><span>2 nights</span><span>£380</span></div>
        <div className="hd-ds-line"><span>Cleaning</span><span>£40</span></div>
        <div className="hd-ds-line tot"><span>Total</span><span>£420</span></div>
        <span className="hd-ds-ok" data-on={step >= 1}>✓ Rental agreement signed</span>
        <span className="hd-ds-pay">{step >= 2 ? "Paid ✓ · no commission" : "Pay £420 by card"}</span>
      </div>
    </div>
  );
}
