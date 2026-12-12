"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Header from "@/components/Header";
import { api } from "@/components/client";
import { PORTALS } from "@/lib/portals";
import { ANNUAL_MONTHS_PAID, ANNUAL_SAVING_PCT, PLANS, gbp, periodPence, type Interval, type PlanKey, DUPLICATE_PENCE, ROOM_QUOTE_OVER, QUOTE_EMAIL, billTotal, extrasText } from "@/lib/plans";
import { SOLUTIONS } from "@/lib/solutions";
import { CountUp, Marquee, useReveal, useTween } from "@/components/Motion";
import { ChannelBoard, ChatMini, CleanMini, GuestTiles, InboxMini, MacWindow, Phone, useScrollProgress } from "@/components/Showcase";
import { AUDIENCES } from "@/lib/site-menu";

const portalName = (k: string) => PORTALS.find((p) => p.key === k)!;


export default function HomePage() {
  const [listings, setListings] = useState(10);
  const [dups, setDups] = useState(0);
  const [rooms, setRooms] = useState(0);
  const extras = dups + rooms;
  const [pick, setPick] = useState<PlanKey>("pro");
  const [billing, setBilling] = useState<Interval>("month");
  const SLIDER_MAX = 100;
  const [waitlist, setWaitlist] = useState(false);
  const n = Math.max(1, listings || 1);
  useReveal();

  return (
    <div className="site ax-site">
      <Header site />
      <main className="ax">
        <Hero />

        <section className="ax-sec ax-light">
          <div className="ax-in">
            <div className="ax-head center" data-reveal="0">
              <span className="ax-kicker">Channel Manager</span>
              <h2>One calendar.<br />Every channel.</h2>
              <p>Airbnb, Booking.com, Vrbo, Expedia and your direct bookings, live on one beautiful calendar. When a stay is booked anywhere, the dates close everywhere, in seconds.</p>
            </div>
            <div className="ax-stage" data-reveal="1"><MacWindow title="TrustiHost · Channels"><ChannelBoard /></MacWindow></div>
            <div className="ax-points" data-reveal="2">
              <div><b>Zero</b><span>double bookings, with clashes caught before they happen</span></div>
              <div><b>Seconds</b><span>to block dates across every booking site</span></div>
              <div><b>Every</b><span>property and channel on one screen, on any device</span></div>
            </div>
          </div>
        </section>

        <section className="ax-sec ax-dark">
          <div className="ax-in ax-split">
            <div className="ax-copy" data-reveal="0">
              <span className="ax-kicker gold">Guest Support</span>
              <h2>Problems, solved before they become reviews.</h2>
              <p>Guests scan a QR code or type a four-letter stay code, tap what&apos;s wrong, and get a fix in their own language. If it needs a person, your team is texted instantly, and the guest can close the page and carry on by text.</p>
              <ul className="ax-ticks">
                <li>Picture tiles for every room and appliance, no typing</li>
                <li>Quick fixes that end call-outs before they start</li>
                <li>Emergency steps for gas, leaks and alarms</li>
                <li>27 languages, translated both ways</li>
              </ul>
            </div>
            <div className="ax-phones" data-reveal="1">
              <Phone className="back"><ChatMini /></Phone>
              <Phone className="front"><GuestTiles /></Phone>
            </div>
          </div>
        </section>

        <section className="ax-sec ax-light">
          <div className="ax-in">
            <div className="ax-head center" data-reveal="0">
              <span className="ax-kicker">The platform</span>
              <h2>Everything between<br />check‑in and check‑out.</h2>
            </div>
            <div className="ax-bento">
              <article className="bx bx-wide bx-dark" data-reveal="0">
                <div className="bx-copy"><span className="ax-kicker gold">Team inbox</span><h3>Every job. One calm inbox.</h3><p>See what needs a reply, take a job in one tap, and message guests in their language.</p></div>
                <InboxMini />
              </article>
              <article className="bx bx-num" data-reveal="1">
                <b className="ax-grad"><CountUp to={27} /></b><h3>languages</h3><p>Guests write in theirs. Your team reads English.</p>
              </article>
              <article className="bx" data-reveal="0">
                <div className="bx-copy"><span className="ax-kicker">Cleaner Manager</span><h3>Turnovers, on autopilot.</h3><p>Cleans from every check-out, with checklists and video walkthroughs.</p></div>
                <CleanMini />
              </article>
              <article className="bx bx-code" data-reveal="1">
                <span className="ax-kicker">Stay codes</span>
                <div className="bx-boxes" aria-hidden="true"><i>K</i><i>7</i><i>P</i><i>M</i></div>
                <h3>No QR code? No problem.</h3><p>Every property has a code guests can type in seconds.</p>
              </article>
              <article className="bx bx-num bx-dark" data-reveal="2">
                <b className="ax-grad gold">24/7</b><h3>AI help for guests</h3><p>Simple problems fixed at 3am, without waking you.</p>
              </article>
              <article className="bx" data-reveal="1">
                <div className="bx-copy"><span className="ax-kicker">Your own address</span><h3>Your brand, front and centre.</h3><p>Guests and your team use your own TrustiHost web address.</p></div>
                <div className="bx-url" aria-hidden="true"><span><b>harbourstays</b>.trustihost.com</span></div>
              </article>
              <article className="bx bx-wide bx-text" data-reveal="0">
                <div className="bx-copy"><span className="ax-kicker">Two-way texting</span><h3>They leave the page. The conversation doesn&apos;t.</h3><p>Guests get a private link by text and simply reply to keep talking to your team.</p></div>
                <div className="bx-sms" aria-hidden="true">
                  <span className="in">Is it OK if Sam comes at 3pm?</span>
                  <span className="out">Perfect, thank you! 🙏</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="ax-sec ax-black">
          <div className="ax-in">
            <div className="ax-stats">
              <div data-reveal="0"><b><CountUp to={15} /></b><span>tools, one subscription</span></div>
              <div data-reveal="1"><b><CountUp to={27} /></b><span>languages for guests</span></div>
              <div data-reveal="2"><b>£0</b><span>setup fees</span></div>
              <div data-reveal="3"><b>1</b><span>place for everything</span></div>
            </div>
          </div>
        </section>

        <section className="ax-sec ax-light" id="who">
          <div className="ax-in">
            <div className="ax-head center" data-reveal="0">
              <span className="ax-kicker">Made for you</span>
              <h2>Built for every kind of host.</h2>
              <p>From a single flat to a portfolio of hundreds.</p>
            </div>
            <div className="ax-aud" data-reveal="1">
              {AUDIENCES.map((a) => (
                <Link key={a.slug} href={`/solutions/${a.slug}`} className="ax-aud-card">
                  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{a.icon}</svg>
                  <b>{a.name}</b><span>{a.short}</span><em>Learn more ›</em>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="ax-sec ax-white">
            <section id="pricing" className="lux-section ax-in" style={{ scrollMarginTop: 80 }}>
              <div className="ax-head center" data-reveal="0">
                <span className="ax-kicker">Pricing</span>
                <h2>Premium. Not pricey.</h2>
                <p>Simple pricing per listing. Pay monthly with no commitment, or yearly and save {ANNUAL_SAVING_PCT}%.</p>
              </div>
              <div className="calc" data-reveal="1">
                <div className="calc-units">
                  <label htmlFor="n-range">How many properties are you managing?</label>
                  <div className="calc-row">
                    <input id="n-range" className="range" type="range" min={1} max={SLIDER_MAX} step={1} value={Math.min(n, SLIDER_MAX)}
                      style={{ ["--fill" as string]: `${((Math.min(n, SLIDER_MAX) - 1) / (SLIDER_MAX - 1)) * 100}%` }}
                      aria-valuetext={`${n} listing${n === 1 ? "" : "s"}`} onChange={(e) => setListings(Number(e.target.value))} />
                    <input id="n" className="calc-num" type="number" inputMode="numeric" min={1} max={5000} aria-label="Number of listings" value={listings || ""}
                      onChange={(e) => setListings(Math.max(0, Math.min(5000, Math.floor(Number(e.target.value) || 0))))} />
                  </div>
                  {n >= SLIDER_MAX && <span className="calc-hint">More than {SLIDER_MAX}? Type the exact number in the box.</span>}
                  <div className="calc-extra">
                    <label htmlFor="n-dup">Duplicate listings <span>{gbp(DUPLICATE_PENCE)} each a month</span></label>
                    <input id="n-dup" className="calc-num" type="number" inputMode="numeric" min={0} max={5000} value={dups || ""} placeholder="0"
                      onChange={(e) => setDups(Math.max(0, Math.min(5000, Math.floor(Number(e.target.value) || 0))))} />
                  </div>
                  <div className="calc-extra">
                    <label htmlFor="n-room">Rooms let separately <span>{gbp(PLANS.find((x) => x.key === pick)!.roomPence)} each a month on {PLANS.find((x) => x.key === pick)!.name}</span></label>
                    <input id="n-room" className="calc-num" type="number" inputMode="numeric" min={0} max={5000} value={rooms || ""} placeholder="0"
                      onChange={(e) => setRooms(Math.max(0, Math.min(5000, Math.floor(Number(e.target.value) || 0))))} />
                  </div>
                  <span className="calc-hint">Same home listed more than once? Each extra listing is {gbp(DUPLICATE_PENCE)}. House let room by room? Count it as one listing for the package, then every room is its own charge: {PLANS.map((x) => `${gbp(x.roomPence)} on ${x.name}`).join(", ")}.</span>
                  {rooms > ROOM_QUOTE_OVER && <span className="calc-hint calc-quote">More than {ROOM_QUOTE_OVER} rooms? <a href={`mailto:${QUOTE_EMAIL}?subject=${encodeURIComponent(`Room pricing quote: ${rooms} rooms`)}`}>Email us for a quote</a> and we&apos;ll price your rooms for you.</span>}
                </div>
                <div className="calc-billing">
                  <span id="billing-label" className="calc-label">Billing preference</span>
                  <div className="billing-toggle" role="radiogroup" aria-labelledby="billing-label">
                    <button type="button" role="radio" aria-checked={billing === "month"} onClick={() => setBilling("month")}>Monthly</button>
                    <button type="button" role="radio" aria-checked={billing === "year"} onClick={() => setBilling("year")}>Annually</button>
                    <span className="save-badge">Save {ANNUAL_SAVING_PCT}%</span>
                  </div>
                  <span className="calc-hint">{billing === "month" ? "No commitment. Cancel any time." : `${12 - ANNUAL_MONTHS_PAID} months free, billed once a year.`}</span>
                </div>
              </div>

              {(() => { const cp = PLANS.find((x) => x.key === pick)!; const tot = billTotal(cp.pence, billing, n, dups, rooms, cp.roomPence); return (
                <div className="calc-total" data-reveal="1" aria-live="polite">
                  <div className="calc-total-copy">
                    <span>Your price on <b>{cp.name}</b></span>
                    <small>{n} listing{n === 1 ? "" : "s"} × {gbp(periodPence(cp.pence, billing))}{extras ? ` + ${extrasText(dups, rooms, billing, cp.roomPence)}` : ""} {billing === "year" ? "a year" : "a month"}</small>
                  </div>
                  <div className="calc-total-amt"><b><Money pence={tot} /></b><small>{billing === "year" ? "a year" : "a month"}</small><Change pence={tot} /></div>
                </div>); })()}

              <div className="plans" role="radiogroup" aria-label="Choose a package">
                {PLANS.map((p, pi) => {
                  const chosen = pick === p.key;
                  return (
                    <div key={p.key} data-reveal={pi} className={`plan${chosen ? " chosen" : ""}${p.key === "pro" ? " featured" : ""}`} role="radio" aria-checked={chosen} tabIndex={0}
                      onClick={() => setPick(p.key)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPick(p.key); } }}>
                      {p.key === "pro" && <span className="plan-flag">Most popular</span>}
                      <h3>{p.name}</h3>
                      <p className="plan-tag">{p.tagline}</p>
                      <p className="plan-price">
                        {billing === "year" && <s className="plan-was">{gbp(p.pence)}</s>}
                        <b><Money pence={billing === "year" ? Math.round(periodPence(p.pence, "year") / 12) : p.pence} /></b><span> per listing / month</span>
                      </p>
                      <p className="plan-billed">+ {gbp(periodPence(p.roomPence, billing))} per room let separately · {gbp(periodPence(DUPLICATE_PENCE, billing))} per duplicate</p>
                      <p className="plan-billed">{billing === "year" ? `Billed ${gbp(periodPence(p.pence, "year"))} per listing yearly` : "Billed monthly · no commitment"}</p>
                      <div className="plan-total" aria-live="polite">
                        <span className="plan-total-label">Total for {n} listing{n === 1 ? "" : "s"}{extras ? ` + ${extras} extra` : ""}</span>
                        <span className="plan-total-amt"><b><Money pence={billTotal(p.pence, billing, n, dups, rooms, p.roomPence)} /></b><small>{billing === "year" ? "a year" : "a month"}</small></span>
                        <Change pence={billTotal(p.pence, billing, n, dups, rooms, p.roomPence)} />
                      </div>
                      <ul className="plan-list">
                        {p.portals.map((k) => { const x = portalName(k); return <li key={k}>{x.name}{!x.live && <span className="soon">Coming soon</span>}</li>; })}
                        {p.extras.map((e) => <li key={e}>{e}</li>)}
                      </ul>
                      {p.buyable
                        ? <Link className="btn plan-cta" href={`/signup?plan=${p.key}&listings=${n}&rooms=${Math.min(rooms || 0, 50)}&dups=${dups || 0}&billing=${billing}`} onClick={(e) => e.stopPropagation()}>Choose {p.name}</Link>
                        : <button className="btn plan-cta" onClick={(e) => { e.stopPropagation(); setPick(p.key); setWaitlist(true); }}>Join the waitlist</button>}
                      {!p.buyable && <p className="plan-note">Opening soon.</p>}
                    </div>
                  );
                })}
              </div>
              {waitlist && <Waitlist listings={n} onClose={() => setWaitlist(false)} />}
              <p className="lux-fine">&quot;Coming soon&quot; tools are included in your package at no extra cost as soon as they&apos;re released. Your price is locked in when you sign up. VAT may apply.</p>
            </section>

        </section>

        <section className="ax-sec ax-light" id="solutions">
          <div className="ax-in">
            <div className="ax-head center" data-reveal="0">
              <span className="ax-kicker">Every tool</span>
              <h2>One subscription.<br />No add-ons.</h2>
              <p>Tools marked &quot;Soon&quot; join your package at no extra cost the day they launch.</p>
            </div>
            <div className="sol-grid">
              {SOLUTIONS.map((x, xi) => (
                <Link key={x.key} href={`/platform/${x.key}`} className="sol" title={x.text} data-reveal={xi % 5}>
                  <span className={`sol-badge${x.live ? " live" : ""}`}>{x.live ? "Live" : "Soon"}</span>
                  <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{x.icon}</svg>
                  <b>{x.name}</b>
                  <span className="sol-text">{x.text}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="ax-sec ax-white">
            <section id="demo" className="demo ax-in" data-reveal="0" style={{ scrollMarginTop: 80 }}>
              <div className="demo-copy">
                <span className="lux-kicker">Free demo</span>
                <h2>See TrustiHost in action</h2>
                <p>Book a free, no-obligation demo with our team. We&apos;ll show you the Channel Manager, Maintenance and Cleaning portals using your own listings, and answer your questions.</p>
                <ul className="demo-list">
                  <li>A 30-minute video call at a time that suits you</li>
                  <li>Tailored to how many listings you run</li>
                  <li>Help moving over from your current tools</li>
                </ul>
              </div>
              <DemoBooking listings={n} />
            </section>

        </section>

        <section className="ax-sec ax-final">
          <div className="ax-in center" data-reveal="0">
            <h2>Your guests deserve the best.<br /><span className="ax-grad gold">So do you.</span></h2>
            <p>Choose your package, pay by card and you&apos;re live in minutes. Monthly plans have no commitment.</p>
            <div className="ax-ctas">
              <a className="ax-btn" href="/signup">Get started</a>
              <a className="ax-link" href="#demo">Book a demo ›</a>
            </div>
          </div>
        </section>

        <SiteFooter />
      </main>
    </div>
  );
}

function Hero() {
  const ref = useScrollProgress<HTMLElement>();
  return (
    <section className="ax-hero" ref={ref}>
      <div className="ax-in center">
        <span className="ax-hero-eye">Channel manager &amp; short-let property software</span>
        <h1>Hosting.<br /><span className="ax-grad gold">Perfected.</span></h1>
        <p>The premium channel manager and operations platform for short-let hosts. Every booking, clean and repair, beautifully in one place.</p>
        <div className="ax-ctas">
          <a className="ax-btn" href="/signup">Get started</a>
          <a className="ax-link" href="#demo">Book a demo ›</a>
        </div>
      </div>
      <div className="ax-hero-stage">
        <MacWindow title="TrustiHost · Channels"><ChannelBoard /></MacWindow>
      </div>
      <div className="ax-works">
        <span>Works with</span>
        <Marquee items={["Airbnb", "Booking.com", "Vrbo", "Expedia", "Plum Guide", "Google Calendar", "iCal"]} />
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="ax-foot">
      <div className="ax-in">
        <div className="ax-foot-cols">
          <div className="ax-foot-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-dark.png" alt="TrustiHost" width={180} height={32} />
            <p>Connect. Manage. Automate. Grow.</p>
          </div>
          <div><b>Platform</b>{SOLUTIONS.filter((x) => x.live).map((x) => <Link key={x.key} href={`/platform/${x.key}`}>{x.name}</Link>)}</div>
          <div><b>Solutions</b>{AUDIENCES.slice(0, 6).map((a) => <Link key={a.slug} href={`/solutions/${a.slug}`}>{a.name}</Link>)}</div>
          <div><b>TrustiHost</b><a href="#pricing">Pricing</a><Link href="/blog">Blog</Link><a href="#demo">Book a demo</a><Link href="/staff">Sign in</Link><Link href="/report">Guest support</Link></div>
        </div>
        <div className="ax-foot-fine"><span>© {new Date().getFullYear()} TrustiHost. All rights reserved.</span><span>Prices exclude VAT where applicable. Sample data shown in illustrations.</span></div>
      </div>
    </footer>
  );
}

/** A "+£5.00" or "−£5.00" chip that pops up for a moment whenever a total changes. */
function Change({ pence }: { pence: number }) {
  const prev = useRef(pence);
  const [d, setD] = useState<{ v: number; id: number } | null>(null);
  useEffect(() => {
    if (pence === prev.current) return;
    const v = pence - prev.current; prev.current = pence;
    setD((x) => ({ v, id: (x?.id ?? 0) + 1 }));
    const t = setTimeout(() => setD(null), 1600);
    return () => clearTimeout(t);
  }, [pence]);
  if (!d) return null;
  return <span key={d.id} className={`price-change ${d.v > 0 ? "up" : "down"}`} aria-hidden="true">{d.v > 0 ? "+" : "−"}{gbp(Math.abs(d.v))}</span>;
}

/** A price that rolls to its new value when the listing count changes. */
function Money({ pence }: { pence: number }) {
  return <>{gbp(Math.round(useTween(pence)))}</>;
}

/** Shows the owner's Calendly booking calendar when one is set, with the request form as the alternative. */
function DemoBooking({ listings }: { listings: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [tab, setTab] = useState<"book" | "call">("book");
  const [booked, setBooked] = useState(false);
  useEffect(() => { api<{ calendlyUrl: string }>("/api/site").then((d) => setUrl(d.calendlyUrl || "")).catch(() => setUrl("")); }, []);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== "https://calendly.com") return;
      if ((e.data as { event?: string })?.event === "calendly.event_scheduled") setBooked(true);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);
  if (url === null) return <div className="demo-form demo-loading"><span className="spin" /></div>;
  if (!url) return <DemoForm listings={listings} />;
  const src = `${url}?embed_type=Inline&embed_domain=${encodeURIComponent(typeof window === "undefined" ? "" : window.location.hostname)}&hide_gdpr_banner=1&primary_color=0b2a17`;
  return (
    <div className="demo-book">
      <div className="billing-toggle demo-tabs" role="tablist" aria-label="How to book">
        <button type="button" role="tab" aria-selected={tab === "book"} onClick={() => setTab("book")}>Pick a time</button>
        <button type="button" role="tab" aria-selected={tab === "call"} onClick={() => setTab("call")}>Ask us to call you</button>
      </div>
      {tab === "book" ? (<>
        {booked && <p className="callout ok" role="status">You&apos;re booked in! Check your email for the invite and joining link.</p>}
        <iframe className="demo-cal" src={src} title="Choose a time for your TrustiHost demo" loading="lazy" />
        <p className="lux-fine">Times are shown in your own time zone. You&apos;ll get a calendar invite by email straight away.</p>
      </>) : <DemoForm listings={listings} />}
    </div>
  );
}

function DemoForm({ listings }: { listings: number }) {
  const [f, setF] = useState({ name: "", email: "", phone: "", company: "", bestTime: "Any time", message: "", website: "" });
  const [count, setCount] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  if (done) return (
    <div className="demo-form demo-done" role="status">
      <span className="demo-tick" aria-hidden="true">✓</span>
      <h3>Thanks, {f.name.split(" ")[0]}!</h3>
      <p>We&apos;ve got your request and will be in touch within one working day to arrange your demo.</p>
    </div>
  );
  return (
    <form className="demo-form" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/demo", { body: { ...f, listings: count ?? listings } }); setDone(true); }
      catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="demo-grid">
        <div className="field"><label htmlFor="dm-n">Your name</label><input id="dm-n" type="text" autoComplete="name" required value={f.name} onChange={set("name")} /></div>
        <div className="field"><label htmlFor="dm-c">Business name <span className="muted">(optional)</span></label><input id="dm-c" type="text" autoComplete="organization" value={f.company} onChange={set("company")} /></div>
        <div className="field"><label htmlFor="dm-e">Email</label><input id="dm-e" type="email" autoComplete="email" required value={f.email} onChange={set("email")} /></div>
        <div className="field"><label htmlFor="dm-p">Phone <span className="muted">(optional)</span></label><input id="dm-p" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} /></div>
        <div className="field"><label htmlFor="dm-l">Number of listings</label><input id="dm-l" type="number" inputMode="numeric" min={1} max={99999} value={count ?? listings} onChange={(e) => setCount(Math.max(1, Math.floor(Number(e.target.value) || 1)))} /></div>
        <div className="field"><label htmlFor="dm-t">Best time to call</label>
          <select id="dm-t" value={f.bestTime} onChange={set("bestTime")}>{["Any time", "Morning", "Afternoon", "Evening"].map((t) => <option key={t}>{t}</option>)}</select></div>
      </div>
      <div className="field"><label htmlFor="dm-m">Anything you&apos;d like us to cover? <span className="muted">(optional)</span></label><textarea id="dm-m" rows={3} value={f.message} onChange={set("message")} /></div>
      <input type="text" name="website" value={f.website} onChange={set("website")} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
      {err && <p className="callout">{err}</p>}
      <button className="btn lux-cta big" disabled={busy}>{busy ? <><span className="spin" /> Sending…</> : "Book my free demo"}</button>
      <p className="lux-fine">No obligation. We&apos;ll only use your details to arrange your demo.</p>
    </form>
  );
}

function Waitlist({ listings, onClose }: { listings: number; onClose: () => void }) {
  const [f, setF] = useState({ name: "", email: "", company: "", website: "" });
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (done) return <p className="callout ok">You&apos;re on the Starter waitlist. We&apos;ll email you as soon as it opens.</p>;
  return (
    <form className="panel" style={{ background: "var(--bg)" }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/waitlist", { body: { ...f, plan: "starter", listings } }); setDone(true); }
      catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <h3>Join the Starter waitlist</h3>
      <p className="muted small">Starter opens when our Channel Manager launches. Leave your details and we&apos;ll let you know.</p>
      <div className="row">
        <div className="field grow"><label htmlFor="wl-n">Your name</label><input id="wl-n" type="text" autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field grow"><label htmlFor="wl-e">Email</label><input id="wl-e" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor="wl-c">Business name <span className="muted">(optional)</span></label><input id="wl-c" type="text" autoComplete="organization" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></div>
      <input type="text" name="website" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
      {err && <p className="callout">{err}</p>}
      <div className="row"><button className="btn primary" disabled={busy}>{busy ? "Joining…" : "Join the waitlist"}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </form>
  );
}
