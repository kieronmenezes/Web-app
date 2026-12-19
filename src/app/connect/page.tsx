"use client";
import { confirmBox } from "@/lib/dialog";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api, ago } from "@/components/client";
import { Icon, Sheet } from "@/app/onboarding/kit";
import { RULES, LISTING_TEXT, OFFER_TEXT, money, nights, type ListingStatus, type OfferStatus } from "@/lib/connect-shared";
import MyProfile from "./profile";
import { HostProfileSheet, Dates, Host, Guests, NewListing, OfferForm, Thread, Review, Report, ReasonTag, type HostCard, type PubListing, type Home, type ListingPrefill } from "./parts";

type Tab = "find" | "pass" | "offers" | "profile";
type Profile = { display_name: string; bio: string; cities: string[]; tagline: string; host_type: string } | null;
type ProfileResp = { profile: Profile; joined: boolean; public: HostCard; network: { hosts: number; open: number }; suggested: string; earnings?: { fees: number; stays: number; swaps: number }; celebrate?: { id: string; ref: string; fee: number; mine: boolean }[] };

export default function ConnectPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ios hc-page">{me.is_admin ? <Suspense fallback={<p className="muted">Loading…</p>}><Connect /></Suspense> : <section className="ios-card"><h1>Host Connect</h1><p className="muted">Only admins can pass on or take bookings. Ask an admin on your team.</p></section>}</div></main>}</StaffGate>;
}

function Connect() {
  const [p, setP] = useState<ProfileResp | null>(null);
  const [err, setErr] = useState("");
  const router = useRouter(), sp = useSearchParams();
  const q = sp?.get("tab"); const tab: Tab = q && ["find", "pass", "offers", "profile"].includes(q) ? (q as Tab) : "find";
  const setTab = (k: Tab) => router.replace(`/connect?tab=${k}`, { scroll: false });
  const load = useCallback(() => api<ProfileResp>("/api/connect/profile").then(setP).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <p className="callout">{err}</p>;
  if (!p) return <p className="muted">Loading…</p>;
  if (!p.profile || !p.joined) return <Join suggested={p.profile?.display_name || p.suggested} existing={p.profile} network={p.network} onJoined={load} />;
  const TABS: [Tab, string, string][] = [["find", "Find bookings", "search"], ["pass", "Pass on a booking", "swap"], ["offers", "My offers", "send"], ["profile", "Profile", "user"]];
  return (
    <>
      <header className="hc-head">
        <div className="grow"><h1>Host Connect</h1><p className="muted">Pass on bookings you can&apos;t take, and fill your empty nights with bookings other hosts can&apos;t. Guests stay on TrustiHost the whole way.</p></div>
        <Host h={p.public} compact onOpen={() => router.push("/staff/profile")} />
      </header>
      <Celebrate items={p.celebrate ?? []} />
      <div className="hc-earn">
        <div className="hc-earn-main"><small>Earned with Pass the Booking this year</small><b>{money((p.earnings?.fees ?? 0) + (p.earnings?.stays ?? 0))}</b></div>
        <div className="hc-earn-bits">
          <span><b>{money(p.earnings?.fees ?? 0)}</b>referral fees</span>
          <span><b>{money(p.earnings?.stays ?? 0)}</b>from guests you took</span>
          <span><b>{p.earnings?.swaps ?? 0}</b>swap{p.earnings?.swaps === 1 ? "" : "s"}</span>
          <span className="hc-live"><i />{p.network.open} live now</span>
        </div>
      </div>
      <nav className="hc-tabs" role="tablist">
        {TABS.map(([k, l, ic]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}><Icon name={ic} size={16} />{l}</button>)}
      </nav>
      {tab === "find" && <Find cities={p.profile.cities} />}
      {tab === "pass" && <Pass cities={p.profile.cities} />}
      {tab === "offers" && <Offers />}
      {tab === "profile" && <MyProfile onChange={load} />}
    </>
  );
}

/* ---------------- join ---------------- */

function Join({ suggested, existing, network, onJoined }: { suggested: string; existing: Profile; network: { hosts: number; open: number }; onJoined: () => void }) {
  const [name, setName] = useState(suggested), [cities, setCities] = useState(existing?.cities.join(", ") ?? ""), [bio, setBio] = useState(existing?.bio ?? ""), [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    try { await api("/api/connect/profile", { method: "PUT", body: { displayName: name, cities, bio, agree, tagline: existing?.tagline ?? "", hostType: existing?.host_type ?? "" } }); onJoined(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="hc-join">
      <section className="hc-hero">
        <p className="ob-eyebrow">Host Connect</p>
        <h1>Never turn a booking away again.</h1>
        <p>Double booked across listings, or more demand than homes? Pass the booking to a trusted host with space. Got empty nights? Take bookings other hosts can&apos;t. Guests stay on TrustiHost, contact details stay private, and you earn a referral fee for every booking you pass on.</p>
        <div className="hc-hero-stats"><span><b>{network.hosts}</b> host{network.hosts === 1 ? "" : "s"} already in</span><span><b>{network.open}</b> booking{network.open === 1 ? "" : "s"} looking for a home</span></div>
      </section>
      <div className="hc-how">
        {[["swap", "Pass it on", "Post the dates, guests and area. Never the guest's name."], ["search", "Hosts offer homes", "Hosts whose homes are free send offers. You compare and choose."], ["check", "The guest confirms", "The guest sees the new home on TrustiHost and confirms. It goes straight into the new host's calendar."], ["star", "Everyone's covered", "Referral fees are recorded, hosts rate each other, and problems can be reported to us."]].map(([ic, t, d], i) => (
          <div key={i} className="hc-how-step"><span className="ios-icon sm" style={{ background: ["#6a3fd2", "#7152de", "#30a46c", "#ff9f0a"][i] }}><Icon name={ic} size={17} /></span><b>{t}</b><small className="muted">{d}</small></div>
        ))}
      </div>
      <section className="ios-card">
        <h2>Your Host Connect profile</h2>
        <p className="muted small">Other hosts see your trading name, the places you host, your rating and how many transfers you&apos;ve done. Never your phone number, email or property addresses.</p>
        <div className="ob-fields">
          <label className="ob-field"><span>Trading name</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="ob-field"><span>Towns and cities you host in</span><input type="text" value={cities} onChange={(e) => setCities(e.target.value)} placeholder="London, Bath, Bristol" /></label>
          <label className="ob-field wide"><span>About you (optional)</span><textarea rows={2} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="12 serviced apartments across north London, 4.9 average guest rating." /></label>
        </div>
        <div className="hc-rules">
          <b>The Host Connect rules</b>
          <ol>{RULES.map((r) => <li key={r.title}><b>{r.title}.</b> {r.text}</li>)}</ol>
          <label className="ob-skip"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span><b>I agree to the Host Connect rules</b><small className="muted">Hosts who break them can be removed from Host Connect.</small></span></label>
        </div>
        {err && <p className="callout small">{err}</p>}
        <div className="ob-actions"><button className="ios-btn ob-big" disabled={!agree || !name.trim() || !cities.trim() || busy} onClick={go}>{busy && <span className="spin" />}Join Host Connect</button></div>
      </section>
    </div>
  );
}

/* ---------------- find bookings ---------------- */

type MarketRow = PubListing & { host: HostCard; myOffer: string | null; cover?: string | null; match: { id: string; name: string }[]; freeElsewhere: number };

/** A colourful stand-in when you have no free home photo for a booking. */
const CITY_BG = ["linear-gradient(135deg,#ff8a5c,#e2466e)", "linear-gradient(135deg,#6fd3ff,#3b82f6)", "linear-gradient(135deg,#7be495,#16a36b)", "linear-gradient(135deg,#c4a6ff,#6a3fd2)", "linear-gradient(135deg,#ffd36b,#f59e0b)", "linear-gradient(135deg,#5eead4,#0d9488)"];
function cityBg(c: string) { let h = 0; for (const ch of c) h = (h * 31 + ch.charCodeAt(0)) | 0; return CITY_BG[Math.abs(h) % CITY_BG.length]; }

function Find({ cities }: { cities: string[] }) {
  const [f, setF] = useState({ city: "", from: "", to: "", guests: "", match: false });
  const [d, setD] = useState<{ listings: MarketRow[]; homes: number } | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    const q = new URLSearchParams(); if (f.city) q.set("city", f.city); if (f.from) q.set("from", f.from); if (f.to) q.set("to", f.to); if (f.guests) q.set("guests", f.guests); if (f.match) q.set("match", "1");
    return api<{ listings: MarketRow[]; homes: number }>(`/api/connect/market?${q}`).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message));
  }, [f]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const matches = d?.listings.filter((l) => l.match.length).length ?? 0;
  return (
    <>
      <div className="hc-filters">
        <label className="hc-f grow"><Icon name="search" size={16} /><input type="search" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} placeholder={cities.length ? `Town or area, e.g. ${cities[0]}` : "Town or area"} aria-label="Town or area" /></label>
        <label className="hc-f"><span>From</span><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="hc-f"><span>To</span><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label className="hc-f"><span>Guests</span><select value={f.guests} onChange={(e) => setF({ ...f, guests: e.target.value })}><option value="">Any</option>{[2, 4, 6, 8, 10, 12].map((n) => <option key={n} value={n}>Up to {n}</option>)}</select></label>
        <button className={`hc-toggle${f.match ? " on" : ""}`} aria-pressed={f.match} onClick={() => setF({ ...f, match: !f.match })}><Icon name="calendar" size={16} />My homes are free</button>
      </div>
      {err && <p className="callout">{err}</p>}
      {!d ? <p className="muted">Loading…</p> : (
        <>
          <p className="muted small hc-count">{d.listings.length} booking{d.listings.length === 1 ? "" : "s"} looking for a home{matches ? <> · <b className="hc-good">{matches} match your free homes</b></> : null}</p>
          {d.listings.length === 0 ? (
            <div className="ob-empty ios-card"><span className="ios-icon lg" style={{ background: "#7152de" }}><Icon name="search" size={30} /></span>
              <h2>No bookings right now</h2><p className="muted">When a host in your area passes on a booking, it appears here and we&apos;ll text you. Try widening the search.</p></div>
          ) : (
            <div className="hc-grid">
              {d.listings.map((l, i) => (
                <button key={l.id} className={`hc-card photo${l.match.length ? " match" : ""}`} style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }} onClick={() => setOpen(l.id)}>
                  <div className="hc-pic" style={l.cover ? undefined : { background: cityBg(l.city) }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {l.cover ? <img src={l.cover} alt="" loading="lazy" /> : null}
                    <span className="hc-pic-shade" />
                    <span className="hc-pic-title"><b>{l.area || l.city}</b><small>{l.area ? l.city : `${l.adults + l.children} guests · ${l.bedrooms} bedroom${l.bedrooms === 1 ? "" : "s"}${l.orig?.baths ? ` · ${l.orig.baths} bath` : ""}`}</small></span>
                    <span className="hc-pic-nights">{nights(l.check_in, l.check_out)} night{nights(l.check_in, l.check_out) === 1 ? "" : "s"}</span>
                    {l.budget_pence ? <span className="hc-pic-price">{money(l.budget_pence)}</span> : null}
                    {l.match.length > 0 && !l.myOffer && <span className="hc-pic-free">✓ {l.match.length === 1 ? `${l.match[0].name} is free` : `${l.match.length} of your homes are free`}</span>}
                  </div>
                  <div className="hc-card-top"><span className="hc-city"><Icon name="home" size={14} />{l.city}{l.area ? ` · ${l.area}` : ""}</span><span className="hc-ref">{l.ref}</span></div>
                  <Dates a={l.check_in} b={l.check_out} />
                  <Guests l={l} />
                  {l.needs.length > 0 && <div className="hc-needs">{l.needs.slice(0, 4).map((n) => <span key={n}>{n}</span>)}{l.needs.length > 4 && <span>+{l.needs.length - 4}</span>}</div>}
                  <div className="hc-money">{l.budget_pence ? <span><b>{money(l.budget_pence)}</b> budget</span> : <span>Budget not given</span>}<span>{l.fee_pct}% referral fee</span></div>
                  <div className="hc-card-foot">
                    <Host h={l.host} compact />
                    {l.myOffer ? <span className="ios-pill st-assigned">{OFFER_TEXT[l.myOffer as OfferStatus]}</span>
                      : l.match.length ? <span className="ios-pill st-fixed"><Icon name="check" size={12} stroke={3} />{l.match.length === 1 ? `${l.match[0].name} is free` : `${l.match.length} homes free`}</span>
                      : <span className="ios-pill plain">{l.offers} offer{l.offers === 1 ? "" : "s"}</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {open && <ListingSheet id={open} onClose={() => setOpen(null)} onChange={load} />}
    </>
  );
}

type Detail = { listing: PubListing; host: HostCard; myOffer: { id: string; status: string; headline: string; price_pence: number } | null; homes: Home[]; own: boolean };
function ListingSheet({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const [hostId, setHostId] = useState<string | null>(null);
  const [d, setD] = useState<Detail | null>(null), [err, setErr] = useState(""), [msg, setMsg] = useState(""), [report, setReport] = useState(false);
  const load = useCallback(() => api<Detail>(`/api/connect/listings/${id}`).then(setD).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  async function withdraw() {
    if (!d?.myOffer || !(await confirmBox("Withdraw your offer?"))) return;
    try { await api(`/api/connect/offers/${d.myOffer.id}`, { body: { action: "withdraw" } }); await load(); onChange(); } catch (e) { setErr((e as Error).message); }
  }
  const l = d?.listing;
  return (
    <Sheet title={l ? `${l.city}${l.area ? ` · ${l.area}` : ""}` : "Booking"} sub={l ? `${l.ref} · posted ${ago(l.created_at)}` : undefined} onClose={onClose} wide>
      {err && <p className="callout small">{err}</p>}
      {!d || !l ? <span className="spin" /> : <>
        <div className="hc-detail">
          <Dates a={l.check_in} b={l.check_out} big />
          <Guests l={l} />
          {l.needs.length > 0 && <div className="hc-needs">{l.needs.map((n) => <span key={n}>{n}</span>)}</div>}
          {l.orig && (l.orig.beds || l.orig.nightly_pence || l.orig.features.length > 0) && (
            <div className="hc-origbox"><b>Match this: the home they booked</b>
              <small>{[l.bedrooms ? `${l.bedrooms} bedroom${l.bedrooms > 1 ? "s" : ""}` : "", l.orig.beds ? `${l.orig.beds} bed${l.orig.beds > 1 ? "s" : ""}` : "", l.orig.baths ? `${l.orig.baths} bathroom${l.orig.baths === 1 ? "" : "s"}` : "", l.prop_type, l.orig.nightly_pence ? `${money(l.orig.nightly_pence)} a night` : ""].filter(Boolean).join(" · ")}</small>
              {l.orig.features.length > 0 && <div className="hc-needs">{l.orig.features.map((n) => <span key={n}>{n}</span>)}</div>}
            </div>
          )}
          <div className="hc-money big">{l.budget_pence ? <span>Guest&apos;s budget <b>{money(l.budget_pence)}</b> ({money(Math.round(l.budget_pence / nights(l.check_in, l.check_out)))}/night)</span> : <span>No budget given</span>}<span>Referral fee <b>{l.fee_pct}%</b></span></div>
          <div className="row"><ReasonTag r={l.reason} />{l.offers > 0 && <span className="ios-pill plain">{l.offers} offer{l.offers === 1 ? "" : "s"} so far</span>}</div>
          {l.notes && <p className="ob-quote small"><span>From the host</span>{l.notes}</p>}
          <div className="hc-from"><small className="muted">Passed on by</small><Host h={d.host} onOpen={setHostId} /></div>
        </div>
        {msg && <p className="ob-ok"><Icon name="check" size={16} />{msg}</p>}
        {d.own ? <p className="muted">This is your booking. Manage it under Pass on a booking.</p>
          : d.myOffer && ["pending", "accepted", "confirmed", "completed"].includes(d.myOffer.status) ? (
            <div className="hc-mine">
              <div className="row" style={{ alignItems: "center" }}><b className="grow">Your offer: {d.myOffer.headline}</b><span className="ios-pill st-assigned">{OFFER_TEXT[d.myOffer.status as OfferStatus]}</span></div>
              <p className="muted small">{money(d.myOffer.price_pence)} for the stay.{d.myOffer.status === "accepted" ? " The host chose your home. Keep the dates free while the guest confirms." : ""}</p>
              <Thread offerId={d.myOffer.id} otherName={d.host?.name ?? "the host"} />
              <div className="ob-row-btns">{["pending", "accepted"].includes(d.myOffer.status) && <button className="ios-btn ghost" onClick={withdraw}>Withdraw offer</button>}<button className="ios-btn ghost" onClick={() => setReport(true)}><Icon name="flag" size={14} />Report</button></div>
            </div>
          ) : l.status === "open" ? <OfferForm l={l} homes={d.homes} onDone={async () => { setMsg("Offer sent. We'll text you if it's chosen."); await load(); onChange(); }} />
          : <p className="muted">This booking isn&apos;t taking offers any more.</p>}
        {report && <Report listingId={l.id} offerId={d.myOffer?.id} onClose={() => setReport(false)} />}
        {hostId && <HostProfileSheet id={hostId} onClose={() => setHostId(null)} />}
      </>}
    </Sheet>
  );
}

/* ---------------- pass on a booking ---------------- */

type MyOffer = { id: string; listing_id: string; headline: string; location: string; description: string; prop_type: string; bedrooms: number; sleeps: number; amenities: string[]; price_pence: number; fee_pence: number | null; status: string; created_at: string; host: HostCard; messages: number; reviewed?: boolean; photos?: string[] };
type MyListing = PubListing & { offers: MyOffer[]; guestLink: string | null; guest: { name: string } | null; guest_first: string; accepted_offer: string | null; guest_invited_at: string | null };

function Pass({ cities }: { cities: string[] }) {
  // Opened from Best bookings with a stay to pass on: start the form with its details filled in.
  const sp = useSearchParams();
  const [prefill] = useState<ListingPrefill | undefined>(() => sp?.get("new") === "1" ? {
    checkIn: sp.get("checkIn") ?? undefined, checkOut: sp.get("checkOut") ?? undefined, city: sp.get("city") ?? undefined,
    adults: Number(sp.get("adults")) > 0 ? Math.min(30, Number(sp.get("adults"))) : undefined, budget: sp.get("budget") ?? undefined, notes: sp.get("notes") ?? undefined, reason: "duplicate",
  } : undefined);
  const [d, setD] = useState<MyListing[] | null>(null), [err, setErr] = useState(""), [creating, setCreating] = useState(!!prefill), [open, setOpen] = useState<string | null>(null), [msg, setMsg] = useState("");
  const load = useCallback(() => api<{ listings: MyListing[] }>("/api/connect/listings").then((r) => { setD(r.listings); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const current = d?.find((l) => l.id === open);
  return (
    <>
      <div className="hc-bar"><p className="muted grow">Bookings you&apos;ve passed on. Hosts with free homes send offers; you choose one and we ask the guest.</p>
        <button className="ios-btn" onClick={() => setCreating(true)}><Icon name="plus" />Pass on a booking</button></div>
      {msg && <p className="ob-ok"><Icon name="check" size={16} />{msg}</p>}
      {err && <p className="callout">{err}</p>}
      {!d ? <p className="muted">Loading…</p> : d.length === 0 ? (
        <div className="ob-empty ios-card"><span className="ios-icon lg" style={{ background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)" }}><Icon name="swap" size={30} /></span>
          <h2>Can&apos;t host a booking?</h2><p className="muted">Double booked, overbooked or out of homes? Pass it on here instead of cancelling. You keep the guest happy and earn a referral fee.</p>
          <button className="ios-btn" onClick={() => setCreating(true)}><Icon name="plus" />Pass on a booking</button></div>
      ) : (
        <div className="hc-list">
          {d.map((l) => {
            const live = l.offers.filter((o) => ["pending", "accepted", "confirmed", "completed"].includes(o.status));
            const best = live.length ? Math.min(...live.map((o) => o.price_pence)) : null;
            return (
              <button key={l.id} className="hc-row" onClick={() => setOpen(l.id)}>
                <div className="grow">
                  <div className="row" style={{ gap: 8 }}><b>{l.city}{l.area ? ` · ${l.area}` : ""}</b><span className="hc-ref">{l.ref}</span></div>
                  <Dates a={l.check_in} b={l.check_out} />
                  <small className="muted">{l.adults + l.children} guest{l.adults + l.children > 1 ? "s" : ""} · {l.bedrooms} bed · {l.fee_pct}% fee</small>
                </div>
                <div className="hc-row-side">
                  <span className={`ios-pill ${l.status === "confirmed" || l.status === "completed" ? "st-fixed" : l.status === "open" ? (live.length ? "amber" : "") : l.status === "guest_invited" ? "st-assigned" : "plain"}`}>{l.status === "open" && live.length ? `${live.length} offer${live.length > 1 ? "s" : ""}` : LISTING_TEXT[l.status as ListingStatus]}</span>
                  {best && l.status === "open" && <small className="muted">from {money(best)}</small>}
                </div>
                <Icon name="chev" size={16} />
              </button>
            );
          })}
        </div>
      )}
      {creating && <NewListing cities={cities} initial={prefill} onClose={() => setCreating(false)} onDone={(ref) => { setCreating(false); setMsg(`${ref} is live. Hosts in the area have been told.`); load(); }} />}
      {current && <MyListingSheet l={current} onClose={() => setOpen(null)} onChange={load} />}
    </>
  );
}

function MyListingSheet({ l, onClose, onChange }: { l: MyListing; onClose: () => void; onChange: () => Promise<unknown> }) {
  const [choosing, setChoosing] = useState<string | null>(null), [chat, setChat] = useState<string | null>(null), [hostId, setHostId] = useState<string | null>(null);
  const [g, setG] = useState({ first: l.guest_first || "", phone: "", text: true });
  const [link, setLink] = useState<string | null>(l.guestLink), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [msg, setMsg] = useState(""), [report, setReport] = useState<string | null>(null);
  const offers = l.offers.filter((o) => o.status !== "withdrawn");
  const chosen = offers.find((o) => o.id === l.accepted_offer);
  const done = ["confirmed", "completed"].includes(l.status);
  const past = l.check_out <= new Date().toISOString().slice(0, 10);
  async function act(offerId: string, body: Record<string, unknown>, note?: string) {
    setBusy(true); setErr("");
    try { const r = await api<{ link?: string; texted?: boolean }>(`/api/connect/offers/${offerId}`, { body }); if (r.link) setLink(r.link); setMsg(note ?? (r.texted ? "Texted the guest their link." : "Done.")); setChoosing(null); await onChange(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function cancel() {
    if (!(await confirmBox("Cancel this transfer? Hosts who offered are told, and any confirmed stay is taken out of their calendar."))) return;
    try { await api(`/api/connect/listings/${l.id}`, { method: "PATCH", body: { cancel: true } }); await onChange(); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  const copy = async () => { if (link) { try { await navigator.clipboard.writeText(link); setMsg("Link copied. Send it to the guest in your booking site's messages."); } catch { setMsg("Select the link and copy it."); } } };
  return (
    <Sheet title={`${l.city}${l.area ? ` · ${l.area}` : ""}`} sub={`${l.ref} · ${LISTING_TEXT[l.status as ListingStatus]}`} onClose={onClose} wide>
      <div className="hc-detail"><Dates a={l.check_in} b={l.check_out} big /><Guests l={l} /></div>
      {msg && <p className="ob-ok"><Icon name="check" size={16} />{msg}</p>}
      {err && <p className="callout small">{err}</p>}

      {l.status === "guest_invited" && chosen && (
        <div className="hc-step-card">
          <span className="ios-icon sm" style={{ background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)" }}><Icon name="clock" size={16} /></span>
          <div className="grow"><b>Waiting for {l.guest_first || "the guest"} to confirm</b><p className="muted small">They&apos;ll see {chosen.host?.name}&apos;s home and confirm on TrustiHost. Then the stay goes into that host&apos;s calendar and we tell you both.</p>
            {link && <div className="ob-linkbox"><Icon name="link" /><input type="text" readOnly value={link} aria-label="Guest link" onFocus={(e) => e.target.select()} /><button className="ios-btn" onClick={copy}>Copy</button></div>}
            <div className="ob-row-btns" style={{ marginTop: 8 }}>
              <input className="hc-inline" type="tel" value={g.phone} onChange={(e) => setG({ ...g, phone: e.target.value })} placeholder="Guest's mobile" aria-label="Guest's mobile" />
              <button className="ios-btn ghost" disabled={busy} onClick={() => act(chosen.id, { action: "resend", guestPhone: g.phone, text: true })}>Text it to the guest</button>
              <button className="ios-btn ghost" disabled={busy} onClick={() => act(chosen.id, { action: "decline" }, "Choice undone. You can pick another offer.")}>Choose a different offer</button>
            </div>
          </div>
        </div>
      )}
      {done && chosen && (
        <div className="hc-step-card good">
          <span className="ios-icon sm" style={{ background: "#30a46c" }}><Icon name="check" size={16} /></span>
          <div className="grow"><b>{l.guest?.name || "The guest"} confirmed {chosen.host?.name}&apos;s home</b>
            <p className="small">{money(chosen.price_pence)} for the stay. Your referral fee: <b>{money(chosen.fee_pence ?? 0)}</b>{chosen.fee_pence ? ((chosen as MyOffer & { fee_paid_at?: string | null }).fee_paid_at ? " · paid to you ✓" : `, paid to you by card when ${chosen.host?.name ?? "they"} unlock the guest's details`) : ""}.</p>
            <p className="muted small">Now cancel the original booking on the booking site, so the guest is refunded there.</p></div>
        </div>
      )}
      {done && chosen && <ReviewOrDone offerId={chosen.id} who={chosen.host?.name ?? "the host"} status={chosen.status} past={past} reviewed={!!chosen.reviewed} asLister onDone={onChange} />}

      <h3 className="hc-h">{offers.length ? `Offers (${offers.length})` : "Offers"}</h3>
      {offers.length === 0 && <p className="muted">No offers yet. Hosts in {l.city} have been told. You&apos;ll get a text when one comes in.</p>}
      <div className="hc-offers">
        {offers.map((o) => (
          <div key={o.id} className={`hc-oc${o.id === l.accepted_offer ? " chosen" : ""}${["declined", "guest_declined"].includes(o.status) ? " faded" : ""}`}>
            <div className="hc-oc-top"><Host h={o.host} onOpen={setHostId} /><div className="hc-oc-price"><b>{money(o.price_pence)}</b><small className="muted">{money(Math.round(o.price_pence / nights(l.check_in, l.check_out)))}/night</small></div></div>
            {(o.photos?.length ?? 0) > 0 && <div className="hc-gal" aria-label="Photos of this home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {o.photos!.slice(0, 5).map((src, i) => <img key={src} src={src} alt={i === 0 ? o.headline : ""} loading="lazy" className={i === 0 ? "big" : ""} />)}
            </div>}
            <h4>{o.headline}</h4>
            <div className="hc-facts"><span><Icon name="home" size={14} />{o.prop_type || "Home"}</span><span><Icon name="bed" size={14} />{o.bedrooms} bed</span>{(o as { bathrooms?: number | string | null }).bathrooms ? <span>🛁 {Number((o as { bathrooms?: number | string | null }).bathrooms)} bath</span> : null}<span><Icon name="users" size={14} />Sleeps {o.sleeps}</span>{o.location && <span><Icon name="search" size={14} />{o.location}</span>}</div>
            {o.description && <p className="small">{o.description}</p>}
            {o.amenities.length > 0 && <div className="hc-needs">{o.amenities.map((a) => <span key={a}>{a}</span>)}</div>}
            <div className="hc-oc-foot">
              <span className="ios-pill plain">{OFFER_TEXT[o.status as OfferStatus]}{l.budget_pence && o.price_pence > l.budget_pence ? " · over budget" : ""}</span>
              <span className="grow" />
              <button className="ios-btn ghost" onClick={() => setChat(chat === o.id ? null : o.id)}><Icon name="chat" size={15} />{o.messages ? `Messages (${o.messages})` : "Message"}</button>
              {l.status === "open" && o.status === "pending" && <>
                <button className="ios-btn ghost" disabled={busy} onClick={() => act(o.id, { action: "decline" }, "Offer declined.")}>Decline</button>
                <button className="ios-btn" onClick={() => setChoosing(o.id)}>Choose</button>
              </>}
              <button className="ob-linkbtn" onClick={() => setReport(o.id)} aria-label="Report this host"><Icon name="flag" size={14} /></button>
            </div>
            {choosing === o.id && (
              <div className="hc-choose">
                <b>Send this home to your guest</b>
                <p className="muted small">The guest gets a TrustiHost link showing {o.host?.name}&apos;s home and confirms there. Their details only go to {o.host?.name} once they confirm.</p>
                <div className="ob-fields">
                  <label className="ob-field"><span>Guest&apos;s first name</span><input type="text" value={g.first} onChange={(e) => setG({ ...g, first: e.target.value })} /></label>
                  <label className="ob-field"><span>Guest&apos;s mobile (optional)</span><input type="tel" value={g.phone} onChange={(e) => setG({ ...g, phone: e.target.value })} placeholder="To text them the link" /></label>
                </div>
                {g.phone && <label className="ob-skip"><input type="checkbox" checked={g.text} onChange={(e) => setG({ ...g, text: e.target.checked })} /><span><b>Text the guest the link</b><small className="muted">Or copy it and send it in your booking site&apos;s messages</small></span></label>}
                <div className="ob-actions"><button className="ios-btn ghost" onClick={() => setChoosing(null)}>Cancel</button><button className="ios-btn" disabled={busy || !g.first.trim()} onClick={() => act(o.id, { action: "accept", guestFirst: g.first, guestPhone: g.phone, text: g.text && !!g.phone }, "Offer chosen. Send the guest their link.")}>{busy && <span className="spin" />}Choose this home</button></div>
              </div>
            )}
            {chat === o.id && <Thread offerId={o.id} otherName={o.host?.name ?? "the host"} />}
          </div>
        ))}
      </div>
      {!["cancelled", "completed"].includes(l.status) && <div className="ob-row-btns"><button className="ios-btn ghost" onClick={cancel}>Cancel this transfer</button></div>}
      {report && <Report offerId={report} onClose={() => setReport(null)} />}
      {hostId && <HostProfileSheet id={hostId} onClose={() => setHostId(null)} />}
    </Sheet>
  );
}

function ReviewOrDone({ offerId, who, status, past, reviewed, asLister, onDone }: { offerId: string; who: string; status: string; past: boolean; reviewed: boolean; asLister?: boolean; onDone: () => Promise<unknown> | void }) {
  const [state, setState] = useState<"form" | "posted" | "public" | "closed">("closed"), [err, setErr] = useState("");
  return (
    <>
      {status === "confirmed" && past && <button className="ios-btn ghost" onClick={async () => { try { await api(`/api/connect/offers/${offerId}`, { body: { action: "complete" } }); await onDone(); } catch (e) { setErr((e as Error).message); } }}>Mark the stay as completed</button>}
      {!reviewed && state === "closed" && <button className="ios-btn" onClick={() => setState("form")}><Icon name="star" size={15} />Review {who}</button>}
      {state === "form" && <Review offerId={offerId} who={who} asLister={asLister} onDone={(pub) => setState(pub ? "public" : "posted")} />}
      {state === "posted" && <p className="ob-ok"><Icon name="check" size={16} />Review posted. It&apos;ll appear once {who} reviews you too.</p>}
      {state === "public" && <p className="ob-ok"><Icon name="check" size={16} />Review posted. Both reviews are now on your profiles.</p>}
      {reviewed && <p className="muted small"><Icon name="check" size={13} /> You&apos;ve reviewed {who}.</p>}
      {err && <p className="callout small">{err}</p>}
    </>
  );
}

/* ---------------- my offers ---------------- */

type OfferRow = MyOffer & { home: string; listing: PubListing; guest: { name: string; email: string; phone: string } | null; reviewed: boolean; feeDue: number | null; won: boolean; guestPaying?: boolean };
function Offers() {
  const [d, setD] = useState<OfferRow[] | null>(null), [err, setErr] = useState(""), [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => api<{ offers: OfferRow[] }>("/api/connect/offers").then((r) => { setD(r.offers); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const today = new Date().toISOString().slice(0, 10);
  if (err) return <p className="callout">{err}</p>;
  if (!d) return <p className="muted">Loading…</p>;
  if (!d.length) return <div className="ob-empty ios-card"><span className="ios-icon lg" style={{ background: "#30a46c" }}><Icon name="send" size={30} /></span><h2>No offers yet</h2><p className="muted">Find a booking your homes are free for and send an offer. When a guest confirms, it lands in your calendar.</p></div>;
  return (
    <div className="hc-list">
      {d.map((o) => {
        const won = o.guest;
        const payFee = async () => { try { const r = await api<{ url?: string; paid?: boolean }>(`/api/connect/offers/${o.id}/fee`, { body: {} }); if (r.url) window.location.href = r.url; else load(); } catch (e) { setErr((e as Error).message); } };
        return (
          <div key={o.id} className={`hc-row static${o.won ? " won" : ""}`}>
            <div className="grow">
              <div className="row" style={{ gap: 8 }}><b>{o.home}</b><span className="muted small">for</span><b>{o.listing.city}</b><span className="hc-ref">{o.listing.ref}</span></div>
              <Dates a={o.listing.check_in} b={o.listing.check_out} />
              <small className="muted">{money(o.price_pence)} · {o.listing.fee_pct}% referral fee to {o.host?.name}</small>
              {o.guestPaying ? (
                <div className="hc-guest hc-fee"><b>🎉 The guest confirmed your home</b><small>They&apos;re paying {money(o.price_pence)} by card. It goes straight to your Stripe, with the referral fee taken off automatically. Their name and contact details unlock as soon as it&apos;s paid.</small></div>
              ) : null}
              {o.won && o.feeDue ? (
                <div className="hc-guest hc-fee">
                  <b>🎉 The guest confirmed your home</b>
                  <small>Pay the {money(o.feeDue)} referral fee to {o.host?.name ?? "the host"} to see the guest&apos;s name and contact details. It&apos;s paid securely by card and goes straight to them.</small>
                  <button className="ios-btn" onClick={payFee}>Pay {money(o.feeDue)} and see guest details</button>
                </div>
              ) : null}
              {won && (
                <div className="hc-guest">
                  <b><Icon name="user" size={14} />{won.name}</b>
                  {won.phone && <a href={`tel:${won.phone}`}>{won.phone}</a>}{won.email && <a href={`mailto:${won.email}`}>{won.email}</a>}
                  <small className="muted">In your calendar. Send check-in details and take payment.{o.fee_pence ? ` Referral fee of ${money(o.fee_pence)} paid ✓` : ""}</small>
                </div>
              )}
              {open === o.id && <Thread offerId={o.id} otherName={o.host?.name ?? "the host"} />}
              {o.won && <ReviewOrDone offerId={o.id} who={o.host?.name ?? "the host"} status={o.status} past={o.listing.check_out <= today} reviewed={o.reviewed} onDone={load} />}
            </div>
            <div className="hc-row-side">
              <span className={`ios-pill ${o.won ? "st-fixed" : o.status === "accepted" ? "st-assigned" : o.status === "pending" ? "amber" : "plain"}`}>{OFFER_TEXT[o.status as OfferStatus]}</span>
              <button className="ob-linkbtn" onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? "Hide messages" : o.messages ? `Messages (${o.messages})` : "Message host"}</button>
              {["pending", "accepted"].includes(o.status) && <button className="ob-linkbtn" onClick={async () => { if ((await confirmBox("Withdraw your offer?"))) { await api(`/api/connect/offers/${o.id}`, { body: { action: "withdraw" } }).catch((e) => setErr(e.message)); load(); } }}>Withdraw</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- confetti + cha-ching when a swap pays out ---------------- */

function chaChing() {
  try {
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const AC = W.AudioContext ?? W.webkitAudioContext; if (!AC) return;
    const ctx = new AC(); void ctx.resume();
    const t0 = ctx.currentTime;
    // "cha": a short noisy click
    const buf = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const n = ctx.createBufferSource(); n.buffer = buf; const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 3000;
    const ng = ctx.createGain(); ng.gain.value = 0.35; n.connect(hp).connect(ng).connect(ctx.destination); n.start(t0);
    // "ching": two bright bell tones
    [[2093, 0.09], [2637, 0.16], [3136, 0.16]].forEach(([f, at]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(0.28, t0 + at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.9);
      o.connect(g).connect(ctx.destination); o.start(t0 + at); o.stop(t0 + at + 1);
    });
    setTimeout(() => void ctx.close(), 1500);
  } catch { /* no sound available */ }
}

function Celebrate({ items }: { items: { id: string; ref: string; fee: number; mine: boolean }[] }) {
  const [show, setShow] = useState<{ ref: string; fee: number; mine: boolean } | null>(null);
  useEffect(() => {
    let seen: string[] = [];
    try { seen = JSON.parse(localStorage.getItem("hc-celebrated") ?? "[]"); } catch { /* private mode */ }
    const fresh = items.find((x) => !seen.includes(x.id));
    if (!fresh) return;
    try { localStorage.setItem("hc-celebrated", JSON.stringify([...seen, fresh.id].slice(-100))); } catch { /* fine */ }
    setShow(fresh);
    chaChing();
    // If the phone blocked the sound, play it on the first tap instead.
    const again = () => { chaChing(); window.removeEventListener("pointerdown", again); };
    window.addEventListener("pointerdown", again, { once: true });
    const t = setTimeout(() => setShow(null), 4200);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", again); };
  }, [items]);
  if (!show) return null;
  const colors = ["#ff5a7a", "#b33fd8", "#4b23b8", "#12c27a", "#ffc93c", "#3db7ff"];
  return (
    <div className="hc-party" onClick={() => setShow(null)} role="status">
      {Array.from({ length: 70 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, background: colors[i % colors.length], animationDelay: `${(i % 14) * 60}ms`, animationDuration: `${1800 + ((i * 53) % 1400)}ms`, transform: `rotate(${(i * 47) % 360}deg)` }} />
      ))}
      <div className="hc-party-card">
        <b>Cha-ching!</b>
        <span>{show.mine ? `${show.ref} swapped. ${show.fee ? `${money(show.fee)} referral fee is on its way to you.` : "Your guest is looked after."}` : `${show.ref} swapped. Your guest's details are unlocked.`}</span>
      </div>
    </div>
  );
}
