"use client";

import { useEffect, useState } from "react";

/**
 * Home page, Host Connect tile: a tiny looping story.
 * 1 a host is double booked and passes the booking on, 2 a nearby host gets the offer,
 * 3 they tap Accept, 4 the guest is placed and the first host earns the referral fee.
 */
export default function PassDemo() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setStep(3); return; }
    const id = setInterval(() => setStep((s) => (s + 1) % 4), 1800);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="pd" data-step={step} aria-label="Example: a host passes on a booking, a nearby host accepts it, and the first host earns a referral fee">
      <div className="pd-row">
      <div className="pd-card pd-from">
        <small>Your listing · Camden</small>
        <b>Double booked 😬</b>
        <span className="pd-meta">19 Dec – 10 Jan · 6 guests</span>
        <span className="pd-btn">{step === 0 ? "Pass it on →" : "Passed ✓"}</span>
        <span className="pd-earn">+£324 referral fee</span>
      </div>
      <span className="pd-arrow" aria-hidden="true" />
      <div className="pd-card pd-to">
        <small>Nearby host · 0.4 miles away</small>
        <b>New booking offer</b>
        <span className="pd-meta">22 nights · £3,237</span>
        <span className="pd-btn ok">{step >= 2 ? "Accepted ✓" : "Accept"}</span>
        <span className="pd-tap" aria-hidden="true" />
      </div>
      </div>
      <p className="pd-cap"><span className="pd-n">{step + 1}/4</span> {["Can't take it? Pass it on.", "A trusted host nearby gets the offer.", "They tap Accept.", "Guest placed. You get paid."][step]}</p>
    </div>
  );
}
