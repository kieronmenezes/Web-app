"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { HEARD_FROM } from "@/lib/heard-from";
import Header from "@/components/Header";
import SiteFooter from "@/components/SiteFooter";
import { api } from "@/components/client";
import { PORTALS } from "@/lib/portals";
import { ANNUAL_MONTHS_PAID, ANNUAL_SAVING_PCT, PLANS, gbp as gbpFull, periodPence, type Interval, type PlanKey, DUPLICATE_PENCE, billTotal, extrasText } from "@/lib/plans";
import { SOLUTIONS } from "@/lib/solutions";
import { HOME_FAQ } from "@/lib/seo";
import { useTween } from "@/components/Motion";
import { ChannelBoard, CleanMini, GuestTiles, InboxMini, Phone } from "@/components/Showcase";
import { AUDIENCES, AUDIENCE_GROUPS } from "@/lib/site-menu";
import { BookingFlow, ChannelStrip, HeroChips, LiveChat, useReveal } from "@/components/SiteMotion";
import "./site.css";

const gbp = (p: number) => gbpFull(p).replace(/\.00$/, "");
const portalName = (k: string) => PORTALS.find((p) => p.key === k)!;
const FREE_MONTHS = 12 - ANNUAL_MONTHS_PAID;

export default function HomePage() {
  const [listings, setListings] = useState(10);
  const [dups, setDups] = useState(0);
  const [rooms, setRooms] = useState(0);
  const extras = dups + rooms;
  const [pick, setPick] = useState<PlanKey>("pro");
  const [billing, setBilling] = useState<Interval>("month");
  const SLIDER_MAX = 100;
  const [waitlist, setWaitlist] = useState(false);
  const [allTools, setAllTools] = useState(false); // phones: tools in development are folded away
  const n = Math.max(1, listings || 1);
  const chosen = PLANS.find((x) => x.key === pick)!;
  const total = billTotal(chosen.pence, billing, n, dups, rooms, chosen.roomPence);
  useReveal();
  const whole = (v: string) => Math.max(0, Math.min(5000, Math.floor(Number(v) || 0)));

  return (
    <div className="site ed">
      <a className="ed-skip" href="#main">Skip to content</a>
      <Header site />
      <main id="main">

        <section className="ed-hero mesh">
          <div className="ed-wrap">
            <div className="ed-hero-copy">
              <p className="ed-label">Short-let software for hosts and property managers</p>
              <h1>Run every short let from <em>one calendar</em></h1>
              <p className="ed-lede">TrustiHost brings in your Airbnb, Booking.com and Vrbo bookings and closes the dates on every other site. It books the clean for check-out day, and texts your maintenance team when a guest reports a fault.</p>
              <div className="ed-actions">
                <a className="ed-btn" href="/signup">Get started</a>
                <a className="ed-btn ghost" href="#demo">Book a demo</a>
              </div>
              <p className="ed-terms"><span>From {gbp(PLANS[0].pence)} per listing a month</span><span>No setup fee</span><span>Cancel monthly plans any time</span></p>
            </div>
            <figure className="ed-shot">
              <div className="ed-shot-frame"><div className="ed-shot-scroll"><ChannelBoard /></div></div><HeroChips />
              <p className="ed-swipe" aria-hidden="true">Swipe to see the whole fortnight →</p>
              <figcaption><span className="ed-label">The calendar</span><span>A sample fortnight for five homes. Each bar is a stay, coloured by the site it came from. A booking on any site closes the same dates everywhere else.</span></figcaption>
            </figure>
            <ChannelStrip />
          </div>
        </section>

        <section className="ed-sec ed-feature" aria-labelledby="f1">
          <div className="ed-wrap">
            <div className="ed-grid ed-sechead" data-rv>
              <div className="c-1-7">
                <div className="ed-meta"><span className="ed-num">01</span><span className="ed-label">Channel manager</span></div>
                <h2 id="f1" style={{ marginTop: 14 }}>One booking in. Everything else handled.</h2>
              </div>
              <p className="ed-body c-8-13" style={{ alignSelf: "end" }}>Link your accounts once. From then on, every booking, cancellation and blocked date moves between your sites as it happens. Scroll to follow one booking through.</p>
            </div>
            <BookingFlow />
          </div>
        </section>

        <section className="ed-sec ink ed-feature" aria-labelledby="f2">
          <div className="ed-wrap ed-grid">
            <div className="c-1-6" data-rv>
              <div className="ed-meta" style={{ display: "flex", gap: 14 }}><span className="ed-num">02</span><span className="ed-label">Guest support and maintenance</span></div>
              <h2 id="f2">A guest reports the boiler at 9pm. Your engineer has the details a minute later.</h2>
              <p className="ed-body">Guests scan the QR code in the hallway, or type the four-letter code on the welcome card, and tap what&apos;s wrong. Simple faults get step-by-step fixes in their own language. Anything else goes to your team by text, with photos, and the guest can keep talking to you by text after they close the page.</p>
              <ul className="ed-points">
                <li><b>Emergencies</b><span>Clear steps for gas, leaks and alarms come first</span></li>
                <li><b>Languages</b><span>27, translated in both directions</span></li>
                <li><b>Your team</b><span>One job queue, with a text or call for every new report</span></li>
              </ul>
            </div>
            <div className="c-7-13">
              <div className="ed-pair" data-rv="r">
                <Phone><GuestTiles /></Phone>
                <LiveChat />
              </div>
            </div>
          </div>
        </section>

        <section className="ed-sec ed-feature" aria-labelledby="f3">
          <div className="ed-wrap">
            <div className="ed-grid" style={{ marginBottom: "clamp(36px, 5vw, 64px)" }}>
              <div className="c-1-7">
                <div className="ed-meta" style={{ display: "flex", gap: 14 }}><span className="ed-num">03</span><span className="ed-label">Cleaning and the team inbox</span></div>
                <h2 id="f3">Check-out at ten. The clean is already booked for eleven.</h2>
              </div>
              <div className="c-8-13" style={{ alignSelf: "end" }}>
                <p className="ed-body">Every check-out becomes a cleaning job on the right day, with that property&apos;s checklist and a short video at the end so you can see it&apos;s ready. Repairs sit in one inbox your team can pick up in a tap.</p>
              </div>
            </div>
            <div className="ed-figs">
              <figure className="ed-fig" data-rv><div><CleanMini /></div><figcaption><span className="ed-label">Cleaner</span><span>The checklist a cleaner works through on their phone, ending with a video walkthrough.</span></figcaption></figure>
              <figure className="ed-fig" data-rv><div><InboxMini /></div><figcaption><span className="ed-label">Inbox</span><span>Open jobs across every property, with who has each one and what still needs a reply.</span></figcaption></figure>
            </div>
          </div>
        </section>

        <section className="ed-sec tight alt" aria-labelledby="also">
          <div className="ed-wrap ed-grid">
            <div className="c-1-4"><h2 id="also" style={{ fontSize: "clamp(1.7rem, 3vw, 2.4rem)" }}>Also in every package</h2></div>
            <dl className="ed-dl c-5-13" data-rv="stagger">
              <div><i className="ed-ico c1" aria-hidden="true">K7</i><dt>Stay codes</dt><dd>Each property has a four-letter code, like <code>K7PM</code>, for guests who can&apos;t scan a QR code.</dd></div>
              <div><i className="ed-ico c2" aria-hidden="true">@</i><dt>Your own web address</dt><dd>Guests and staff use <code>yourname.trustihost.com</code>, not ours.</dd></div>
              <div><i className="ed-ico c3" aria-hidden="true">⇄</i><dt>Texting both ways</dt><dd>Guests get a private link by text and reply to it like any other message.</dd></div>
              <div><i className="ed-ico c4" aria-hidden="true">∞</i><dt>Unlimited team members</dt><dd>Add cleaners, engineers and office staff without paying per seat.</dd></div>
            </dl>
          </div>
        </section>

        <section className="ed-sec" id="who" aria-labelledby="who-h">
          <div className="ed-wrap">
            <div className="ed-grid ed-sechead" data-rv>
              <div className="c-1-7"><h2 id="who-h">One flat or two hundred, the same tools.</h2></div>
              <p className="ed-body c-8-13" style={{ alignSelf: "end" }}>Pick the closest match to see which parts of TrustiHost matter most for how you let.</p>
            </div>
            <div className="ed-index" data-rv="stagger">
              {AUDIENCE_GROUPS.map((g) => (
                <div key={g.key}>
                  <h3>{g.title}</h3>
                  <ul>{AUDIENCES.filter((a) => a.group === g.key).map((a) => (
                    <li key={a.slug}><Link href={`/solutions/${a.slug}`}><b>{a.name}</b><span>{a.short}</span><i aria-hidden="true">→</i></Link></li>
                  ))}</ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="ed-sec alt" id="pricing" aria-labelledby="price-h" style={{ scrollMarginTop: 72 }}>
          <div className="ed-wrap">
            <div className="ed-grid ed-sechead" data-rv>
              <div className="c-1-7">
                <div className="ed-meta" style={{ display: "flex", gap: 14, marginBottom: 18 }}><span className="ed-label">Pricing</span></div>
                <h2 id="price-h">Priced per listing. No setup fee.</h2>
              </div>
              <p className="ed-body c-8-13" style={{ alignSelf: "end" }}>Pay monthly and cancel when you like, or pay yearly and get {FREE_MONTHS} months free. Rooms are £35 each on Complete, and extra listings of the same home cost less.</p>
            </div>

            <div className="ed-calc" data-rv>
              <div>
                <div className="ed-field" style={{ borderBottom: 0, paddingBottom: 0 }}>
                  <label htmlFor="n">Properties</label>
                  <small>Each home or flat you list.</small>
                  <input id="n" type="number" inputMode="numeric" min={1} max={5000} value={listings || ""} onChange={(e) => setListings(whole(e.target.value))} />
                  <input className="ed-range" type="range" min={1} max={SLIDER_MAX} step={1} value={Math.min(n, SLIDER_MAX)} aria-label="Properties"
                    style={{ ["--fill" as string]: `${((Math.min(n, SLIDER_MAX) - 1) / (SLIDER_MAX - 1)) * 100}%` }}
                    aria-valuetext={`${n} propert${n === 1 ? "y" : "ies"}`} onChange={(e) => setListings(Number(e.target.value))} />
                </div>
                <div className="ed-field" style={{ borderTop: "1px solid var(--rule)" }}>
                  <label htmlFor="n-room">Rooms let separately</label>
                  <small>{chosen.roomPence < chosen.pence ? `${gbp(chosen.roomPence)} a room on ${chosen.name}` : `Same as a property on ${chosen.name} (${gbp(chosen.roomPence)} a room)`}</small>
                  <input id="n-room" type="number" inputMode="numeric" min={0} max={5000} value={rooms || ""} placeholder="0" onChange={(e) => setRooms(whole(e.target.value))} />
                </div>
                <div className="ed-field">
                  <label htmlFor="n-dup">Duplicate listings</label>
                  <small>Extra listings of a home you&apos;ve already counted, {gbp(DUPLICATE_PENCE)} each</small>
                  <input id="n-dup" type="number" inputMode="numeric" min={0} max={5000} value={dups || ""} placeholder="0" onChange={(e) => setDups(whole(e.target.value))} />
                </div>
              </div>
              <div className="ed-calc-side">
                <span id="billing-label" className="ed-label">Billing</span>
                <div className="ed-toggle" role="radiogroup" aria-labelledby="billing-label" style={{ alignSelf: "flex-start" }}>
                  <button type="button" role="radio" aria-checked={billing === "month"} onClick={() => setBilling("month")}>Monthly</button>
                  <button type="button" role="radio" aria-checked={billing === "year"} onClick={() => setBilling("year")}>Yearly, save {ANNUAL_SAVING_PCT}%</button>
                </div>
                <div className="ed-total" aria-live="polite">
                  <span className="ed-label">{chosen.name}, {billing === "year" ? "per year" : "per month"}</span>
                  <b><Money pence={total} /></b>
                  <small className="ed-mono">{n} × {gbp(periodPence(chosen.pence, billing))}{extras ? ` + ${extrasText(dups, rooms, billing, chosen.roomPence)}` : ""}</small>
                </div>
              </div>
            </div>

            <div className="ed-plan-tabs" role="group" aria-label="Show package">
              {PLANS.map((p) => <button key={p.key} type="button" aria-pressed={pick === p.key} onClick={() => setPick(p.key)}>{p.name}<small><Money pence={billing === "year" ? Math.round(periodPence(p.pence, "year") / 12) : p.pence} /></small></button>)}
            </div>
            <div className="ed-plans" data-rv="stagger" role="radiogroup" aria-label="Choose a package">
              {PLANS.map((p) => {
                const on = pick === p.key;
                return (
                  <div key={p.key} className="ed-plan" role="radio" aria-checked={on} tabIndex={0}
                    onClick={() => setPick(p.key)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPick(p.key); } }}>
                    <h3>{p.name}</h3>
                    <p className="tag">{p.tagline}</p>
                    <div>
                      {billing === "year" && <span className="was">{gbp(p.pence)}</span>}
                      <p className="price"><Money pence={billing === "year" ? Math.round(periodPence(p.pence, "year") / 12) : p.pence} /><small>a listing per month</small></p>
                    </div>
                    <p className="meta">{billing === "year" ? `Billed ${gbp(periodPence(p.pence, "year"))} a listing yearly.` : "Billed monthly, no commitment."} {p.roomPence < p.pence ? `Rooms ${gbp(periodPence(p.roomPence, billing))} each.` : "Rooms cost the same as a property."}</p>
                    <p className="for">{n} propert{n === 1 ? "y" : "ies"}{extras ? ` + ${extras} more` : ""}: <Money pence={billTotal(p.pence, billing, n, dups, rooms, p.roomPence)} /> {billing === "year" ? "a year" : "a month"}</p>
                    <ul>
                      {p.portals.map((k) => { const x = portalName(k); return <li key={k}>{x.name}{!x.live && <em>Coming</em>}</li>; })}
                      {p.extras.map((e) => <li key={e}>{e}</li>)}
                    </ul>
                    {p.buyable
                      ? <Link className="ed-btn" href={`/signup?plan=${p.key}&listings=${n}&rooms=${Math.min(rooms || 0, 50)}&dups=${dups || 0}&billing=${billing}`} onClick={(e) => e.stopPropagation()}>Choose {p.name}</Link>
                      : <button className="ed-btn" onClick={(e) => { e.stopPropagation(); setPick(p.key); setWaitlist(true); }}>Join the waitlist</button>}
                  </div>
                );
              })}
            </div>
            {waitlist && <Waitlist listings={n} onClose={() => setWaitlist(false)} />}
            <p className="ed-fine" style={{ marginTop: 28 }}>Tools marked &quot;Coming&quot; are added to your package at no extra cost when they launch. You keep the price you signed up at. VAT may apply.</p>
          </div>
        </section>

        <section className="ed-sec" id="solutions" aria-labelledby="tools-h">
          <div className="ed-wrap">
            <div className="ed-grid ed-sechead" data-rv>
              <div className="c-1-7"><h2 id="tools-h">Everything in the subscription</h2></div>
              <p className="ed-body c-8-13" style={{ alignSelf: "end" }}>What&apos;s available today, and what&apos;s being built. Nothing on this list is sold as an add-on.</p>
            </div>
            <table className={`ed-table${allTools ? " all" : ""}`} data-rv>
              <thead><tr><th scope="col">Tool</th><th scope="col">What it does</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {[...SOLUTIONS].sort((a, b) => Number(b.live) - Number(a.live)).map((x) => (
                  <tr key={x.key} className={x.live ? "" : "soon"}>
                    <th scope="row"><Link href={`/platform/${x.key}`}>{x.name}</Link></th>
                    <td>{x.text}</td>
                    <td className={`st${x.live ? " live" : ""}`}>{x.live ? "Available" : "In development"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!allTools && <button type="button" className="ed-btn ghost ed-more" onClick={() => setAllTools(true)}>Show the {SOLUTIONS.filter((x) => !x.live).length} tools in development</button>}
          </div>
        </section>

        <section className="ed-sec" id="faq" aria-labelledby="faq-h">
          <div className="ed-wrap ed-grid">
            <div className="c-1-5"><h2 id="faq-h" style={{ fontSize: "clamp(1.7rem, 3vw, 2.4rem)" }}>Questions hosts ask</h2></div>
            <div className="ed-faq c-6-13" data-rv>
              {HOME_FAQ.map((f) => (
                <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>
              ))}
            </div>
          </div>
        </section>

        <section className="ed-sec alt ed-demo" id="demo" aria-labelledby="demo-h" style={{ scrollMarginTop: 72 }}>
          <div className="ed-wrap ed-grid">
            <div className="c-1-5">
              <span className="ed-label">Demo</span>
              <h2 id="demo-h" style={{ marginTop: 18 }}>See it with your own listings.</h2>
              <p className="ed-body" style={{ marginTop: 22 }}>A 30-minute video call. We&apos;ll put your properties on the calendar, show you cleaning and maintenance, and talk through moving over from what you use now.</p>
            </div>
            <div className="c-6-13"><DemoBooking listings={n} /></div>
          </div>
        </section>

        <section className="ed-sec tight">
          <div className="ed-wrap ed-close" data-rv>
            <h2>Choose a package, add your card and connect your first listing today.</h2>
            <div className="ed-actions"><a className="ed-btn" href="/signup">Get started</a><a className="ed-link" href="#pricing">Compare packages</a></div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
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
        <p className="ed-fine">Times are shown in your own time zone. You&apos;ll get a calendar invite by email straight away.</p>
      </>) : <DemoForm listings={listings} />}
    </div>
  );
}

function DemoForm({ listings }: { listings: number }) {
  const [f, setF] = useState({ name: "", email: "", phone: "", company: "", bestTime: "Any time", heardFrom: "", heardFromOther: "", message: "", website: "" });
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
        <div className="field"><label htmlFor="dm-h">How did you hear about us? <span className="muted">(optional)</span></label>
          <select id="dm-h" value={f.heardFrom} onChange={set("heardFrom")}><option value="">Choose one</option>{HEARD_FROM.map((t) => <option key={t}>{t}</option>)}<option value="other">Somewhere else</option></select></div>
        {f.heardFrom === "other" && <div className="field"><label htmlFor="dm-ho">Where?</label><input id="dm-ho" type="text" maxLength={80} value={f.heardFromOther} onChange={set("heardFromOther")} /></div>}
      </div>
      <div className="field"><label htmlFor="dm-m">Anything you&apos;d like us to cover? <span className="muted">(optional)</span></label><textarea id="dm-m" rows={3} value={f.message} onChange={set("message")} /></div>
      <input type="text" name="website" value={f.website} onChange={set("website")} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
      {err && <p className="callout">{err}</p>}
      <button className="btn" disabled={busy}>{busy ? <><span className="spin" /> Sending…</> : "Book my free demo"}</button>
      <p className="ed-fine">No obligation. We&apos;ll only use your details to arrange your demo.</p>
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
