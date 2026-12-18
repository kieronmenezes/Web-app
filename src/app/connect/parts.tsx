"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ago, poll } from "@/components/client";
import { Icon, Sheet } from "@/app/onboarding/kit";
import { AMENITIES, FEES, NEEDS, REASONS, TYPES, HIDDEN, ASPECTS, LEVELS, POINTS, REVIEW_BLIND_DAYS, dayLabel, money, nights, reasonLabel, redact } from "@/lib/connect-shared";

export type HostCard = {
  id: string | null; name: string; tagline?: string; type?: string; bio: string; cities: string[]; since: string; photo?: string | null;
  rating: number | null; reviews: number; transfers: number; passed?: number; received?: number; listed?: number; points?: number; level?: string; homes: number; verified: boolean;
} | null;
export type PubListing = {
  id: string; ref: string; city: string; area: string; check_in: string; check_out: string; adults: number; children: number; bedrooms: number; prop_type: string;
  needs: string[]; budget_pence: number | null; fee_pct: number; orig?: { beds: number | null; baths?: number | null; features: string[]; nightly_pence: number | null }; reason: string; notes: string; status: string; created_at: string; offers: number;
};

export function Dates({ a, b, big }: { a: string; b: string; big?: boolean }) {
  const n = nights(a, b);
  return <div className={`hc-dates${big ? " big" : ""}`}><span>{dayLabel(a)}</span><Icon name="chev" size={big ? 18 : 14} /><span>{dayLabel(b)}</span><em>{n} night{n === 1 ? "" : "s"}</em></div>;
}

export function Avatar({ name, photo, size = 40 }: { name: string; photo?: string | null; size?: number }) {
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  // eslint-disable-next-line @next/next/no-img-element
  return photo ? <img className="hc-av" src={photo} alt="" width={size} height={size} style={{ width: size, height: size }} />
    : <span className="hc-av" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials}</span>;
}

export function LevelBadge({ level }: { level?: string }) {
  if (!level) return null;
  const l = LEVELS.find((x) => x.name === level) ?? LEVELS[0];
  return <span className="hc-level" style={{ "--lv": l.color } as React.CSSProperties}><Icon name="star" size={10} />{l.name}</span>;
}

export function Host({ h, compact, onOpen }: { h: HostCard; compact?: boolean; onOpen?: (id: string) => void }) {
  if (!h) return null;
  const body = (
    <>
      <Avatar name={h.name} photo={h.photo} size={compact ? 30 : 40} />
      <div className="grow">
        <b>{h.name}{h.verified && <span className="hc-ver" title="Verified TrustiHost host"><Icon name="check" size={11} stroke={3.4} /></span>}{!compact && <LevelBadge level={h.level} />}</b>
        <small className="muted">{h.rating ? <><span className="hc-star"><Icon name="star" size={12} /></span>{h.rating.toFixed(1)} ({h.reviews}) · </> : "No reviews yet · "}{h.transfers} transfer{h.transfers === 1 ? "" : "s"}{!compact && ` · ${h.homes} home${h.homes === 1 ? "" : "s"}`}</small>
      </div>
      {onOpen && h.id && <span className="hc-host-more">Profile<Icon name="chev" size={13} /></span>}
      {!h.id && <span className="hc-anon" title="You'll see who this host is once the transfer is agreed">🔒 Name shown once agreed</span>}
    </>
  );
  // Anonymous until the transfer is agreed (no id): show the track record but no profile link.
  return onOpen && h.id ? <button type="button" className={`hc-host link${compact ? " compact" : ""}`} onClick={() => onOpen(h.id!)}>{body}</button> : <div className={`hc-host${compact ? " compact" : ""}`}>{body}</div>;
}

export function Guests({ l }: { l: Pick<PubListing, "adults" | "children" | "bedrooms" | "prop_type"> }) {
  return (
    <div className="hc-facts">
      <span><Icon name="users" size={14} />{l.adults} adult{l.adults > 1 ? "s" : ""}{l.children ? `, ${l.children} child${l.children > 1 ? "ren" : ""}` : ""}</span>
      <span><Icon name="bed" size={14} />{l.bedrooms ? `${l.bedrooms} bedroom${l.bedrooms > 1 ? "s" : ""}` : "Studio OK"}</span>
      {l.prop_type && <span><Icon name="home" size={14} />{l.prop_type}</span>}
    </div>
  );
}

/** A warning shown live while typing, if the text would have contact details hidden. */
export function HiddenHint({ text }: { text: string }) {
  if (!text || !redact(text).hidden) return null;
  return <small className="hc-hidden"><Icon name="shield" size={13} />Contact details and links will be replaced with &quot;{HIDDEN}&quot;. Keep everything on TrustiHost.</small>;
}

function Chips({ all, value, onChange }: { all: readonly string[]; value: string[]; onChange: (v: string[]) => void }) {
  return <div className="hc-chips">{all.map((a) => <button type="button" key={a} aria-pressed={value.includes(a)} onClick={() => onChange(value.includes(a) ? value.filter((x) => x !== a) : [...value, a])}>{a}</button>)}</div>;
}
function Stepper({ label, value, set, min = 0, max = 20 }: { label: string; value: number; set: (n: number) => void; min?: number; max?: number }) {
  return (
    <div className="hc-step"><span>{label}</span>
      <div><button type="button" aria-label={`Fewer ${label.toLowerCase()}`} onClick={() => set(Math.max(min, value - 1))} disabled={value <= min}>−</button><b aria-live="polite">{value}</b><button type="button" aria-label={`More ${label.toLowerCase()}`} onClick={() => set(Math.min(max, value + 1))} disabled={value >= max}>+</button></div>
    </div>
  );
}

/* ---------------- pass a booking on ---------------- */

export type ListingPrefill = { checkIn?: string; checkOut?: string; city?: string; adults?: number; budget?: string; notes?: string; reason?: string };
export function NewListing({ cities, onClose, onDone, initial }: { cities: string[]; onClose: () => void; onDone: (ref: string) => void; initial?: ListingPrefill }) {
  const [f, setF] = useState({ reason: initial?.reason ?? "duplicate", city: initial?.city || cities[0] || "", area: "", checkIn: initial?.checkIn ?? "", checkOut: initial?.checkOut ?? "", type: "", budget: initial?.budget ?? "", notes: initial?.notes ?? "" });
  const [adults, setAdults] = useState(initial?.adults ?? 2), [children, setChildren] = useState(0), [bedrooms, setBedrooms] = useState(1);
  const [needs, setNeeds] = useState<string[]>([]);
  const [fee, setFee] = useState(10);
  const [orig, setOrig] = useState({ nightly: "" }), [origFeatures, setOrigFeatures] = useState<string[]>([]);
  const [origBeds, setOrigBeds] = useState(2), [origBaths, setOrigBaths] = useState(1);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function go() {
    setBusy(true); setErr("");
    try { const r = await api<{ ref: string }>("/api/connect/listings", { body: { ...f, adults, children, bedrooms, needs, fee, origBeds, origBaths, origNightly: orig.nightly, origFeatures } }); onDone(r.ref); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  const n = f.checkIn && f.checkOut ? nights(f.checkIn, f.checkOut) : 0;
  return (
    <Sheet title="Pass on a booking" sub="Hosts see the area, dates and needs. Never the guest." onClose={onClose} wide>
      <div className="ob-form">
        <label className="ob-field wide"><span>Why are you passing it on?</span>
          <select value={f.reason} onChange={set("reason")}>{REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></label>
        <div className="ob-fields">
          <label className="ob-field"><span>Town or city</span><input type="text" value={f.city} onChange={set("city")} placeholder="London" /></label>
          <label className="ob-field"><span>Area (optional)</span><input type="text" value={f.area} onChange={set("area")} placeholder="Camden, near the station" /></label>
          <label className="ob-field"><span>Check-in</span><input type="date" value={f.checkIn} onChange={set("checkIn")} /></label>
          <label className="ob-field"><span>Check-out</span><input type="date" value={f.checkOut} min={f.checkIn || undefined} onChange={set("checkOut")} />{n > 0 && <small className="muted">{n} night{n > 1 ? "s" : ""}</small>}</label>
        </div>
        <div className="hc-steps">
          <Stepper label="Adults" value={adults} set={setAdults} min={1} max={30} />
          <Stepper label="Children" value={children} set={setChildren} />
        </div>
        <label className="ob-field wide"><span>Type of home (optional)</span>
          <select value={f.type} onChange={set("type")}><option value="">Any</option>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <div className="hc-origbox">
          <b>The home they booked</b><small className="muted">So hosts can match it like for like. No photos, so nobody can find your listing.</small>
          <div className="hc-steps">
            <Stepper label="Bedrooms" value={bedrooms} set={setBedrooms} />
            <Stepper label="Beds" value={origBeds} set={setOrigBeds} min={1} max={40} />
            <Stepper label="Bathrooms" value={origBaths} set={setOrigBaths} min={1} max={20} />
          </div>
          <div className="ob-fields">
            <label className="ob-field"><span>Price a night</span><input type="text" inputMode="decimal" value={orig.nightly} onChange={(e) => setOrig({ ...orig, nightly: e.target.value })} placeholder="£, e.g. 120" /></label>
          </div>
          <div className="ob-field wide"><span>Key features</span><Chips all={AMENITIES} value={origFeatures} onChange={setOrigFeatures} /></div>
        </div>
        <div className="ob-field wide"><span>What the guest needs</span><Chips all={NEEDS} value={needs} onChange={setNeeds} /></div>
        <div className="ob-fields">
          <label className="ob-field"><span>Guest&apos;s budget for the stay (optional)</span><input type="text" inputMode="decimal" value={f.budget} onChange={set("budget")} placeholder="£ total, e.g. 450" /></label>
          <div className="ob-field"><span>Your referral fee</span>
            <div className="ios-seg hc-fee" role="group" aria-label="Referral fee">{FEES.map((x) => <button type="button" key={x} aria-pressed={fee === x} onClick={() => setFee(x)}>{x}%</button>)}</div>
            <small className="muted">Of the price, paid to you by the host who takes the booking.</small></div>
        </div>
        <label className="ob-field wide"><span>Anything else hosts should know</span><textarea rows={2} value={f.notes} onChange={set("notes")} placeholder="Arriving late, travelling for a wedding, quiet couple…" /><HiddenHint text={f.notes} /></label>
        <p className="hc-privacy"><Icon name="shield" size={16} />Don&apos;t include the guest&apos;s name or contact details. You&apos;ll only share those with the guest&apos;s permission, once they confirm the new home.</p>
        {err && <p className="callout small" role="alert">{err}{/stripe/i.test(err) && <> <a className="ios-btn" style={{ marginTop: 8, display: "inline-flex" }} href="/staff/integrations#stripe">Connect Stripe</a></>}</p>}
        <div className="ob-actions"><button className="ios-btn ghost" onClick={onClose}>Cancel</button><button className="ios-btn" disabled={busy || !f.city || !f.checkIn || !f.checkOut} onClick={go}>{busy && <span className="spin" />}Share with hosts</button></div>
      </div>
    </Sheet>
  );
}

/* ---------------- offer a home ---------------- */

export type Home = { id: string; name: string; city: string; free: boolean; near: boolean };
export function OfferForm({ l, homes, onDone }: { l: PubListing; homes: Home[]; onDone: () => void }) {
  const free = homes.filter((h) => h.free);
  const [home, setHome] = useState(free[0]?.id ?? "");
  const [f, setF] = useState({ headline: "", location: "", type: l.prop_type || "", description: "", price: l.budget_pence ? String(Math.round(l.budget_pence / 100)) : "" });
  const [bedrooms, setBedrooms] = useState(Math.max(1, l.bedrooms)), [sleeps, setSleeps] = useState(Math.max(2, l.adults + l.children)), [baths, setBaths] = useState(Math.max(1, Math.round(l.orig?.baths ?? 1)));
  const [amen, setAmen] = useState<string[]>(["Wi-Fi", "Self check-in"]);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const n = nights(l.check_in, l.check_out), price = Number(f.price) || 0, fee = Math.round(price * l.fee_pct) / 100;
  if (!homes.length) return <div className="ob-note"><Icon name="info" /><div><b>Add a home first</b><p>Offers are made from your listings, so add one under Listings.</p></div></div>;
  if (!free.length) return <div className="ob-note"><Icon name="calendar" /><div><b>None of your homes are free</b><p>Every home has a booking or block on these dates.</p></div></div>;
  async function go() {
    setBusy(true); setErr("");
    try { await api(`/api/connect/listings/${l.id}/offers`, { body: { propertyId: home, ...f, bedrooms, bathrooms: baths, sleeps, amenities: amen } }); onDone(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="ob-form hc-offer">
      <h3>Offer one of your homes</h3>
      <label className="ob-field wide"><span>Which home</span>
        <select value={home} onChange={(e) => setHome(e.target.value)}>
          {homes.map((h) => <option key={h.id} value={h.id} disabled={!h.free}>{h.name}{h.city ? ` (${h.city})` : ""}{h.free ? " · free" : " · booked"}</option>)}
        </select>
        <small className="muted">Only you see the name. The other host and the guest see your description.</small></label>
      <div className="ob-fields">
        <label className="ob-field wide"><span>Headline</span><input type="text" maxLength={90} value={f.headline} onChange={set("headline")} placeholder="Bright 2-bed flat with balcony, 5 min from the station" /><HiddenHint text={f.headline} /></label>
        <label className="ob-field"><span>Where it is</span><input type="text" value={f.location} onChange={set("location")} placeholder={`${l.city}, 1 mile from the original`} /></label>
        <label className="ob-field"><span>Type</span><select value={f.type} onChange={set("type")}><option value="">Choose…</option>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
      </div>
      <div className="hc-steps"><Stepper label="Bedrooms" value={bedrooms} set={setBedrooms} /><Stepper label="Bathrooms" value={baths} set={setBaths} min={1} max={20} /><Stepper label="Sleeps" value={sleeps} set={setSleeps} min={1} max={40} /></div>
      <div className="ob-field wide"><span>What it has</span><Chips all={AMENITIES} value={amen} onChange={setAmen} /></div>
      <label className="ob-field wide"><span>Describe it for the guest</span><textarea rows={3} value={f.description} onChange={set("description")} placeholder="What makes it a good swap: space, location, parking, how check-in works." /><HiddenHint text={f.description} /></label>
      <div className="hc-price">
        <label className="ob-field"><span>Total price for {n} night{n > 1 ? "s" : ""}</span><input type="text" inputMode="decimal" value={f.price} onChange={set("price")} placeholder="£" /></label>
        <div className="hc-sum">
          {price > 0 && <><span>{money(Math.round((price / n) * 100))} a night</span>
            {l.budget_pence ? <span className={price * 100 > l.budget_pence ? "over" : "ok"}>{price * 100 > l.budget_pence ? `${money(price * 100 - l.budget_pence)} over the guest's budget` : "Within the guest's budget"}</span> : null}
            <span>Referral fee {l.fee_pct}%: {money(Math.round(fee * 100))} · you keep {money(Math.round((price - fee) * 100))}</span></>}
        </div>
      </div>
      {err && <p className="callout small" role="alert">{err}</p>}
      <div className="ob-actions"><button className="ios-btn" disabled={busy || !home || !f.headline.trim() || !price} onClick={go}>{busy && <span className="spin" />}Send offer</button></div>
    </div>
  );
}

/* ---------------- conversation between the two hosts ---------------- */

export function Thread({ offerId, otherName }: { offerId: string; otherName: string }) {
  const [msgs, setMsgs] = useState<{ id: number; body: string; hidden: boolean; mine: boolean; created_at: string }[] | null>(null);
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(() => api<{ messages: NonNullable<typeof msgs> }>(`/api/connect/offers/${offerId}/messages`).then((r) => setMsgs(r.messages)).catch((e) => setErr(e.message)), [offerId]);
  useEffect(() => { load(); return poll(load, 15000); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs?.length]);
  async function send() {
    if (!text.trim()) return;
    setBusy(true); setErr("");
    try { await api(`/api/connect/offers/${offerId}/messages`, { body: { text } }); setText(""); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="hc-thread">
      <div className="hc-thread-head"><Icon name="chat" size={16} /><b>Messages with {otherName}</b></div>
      <div className="hc-msgs">
        {msgs === null ? <span className="spin" /> : msgs.length === 0 ? <p className="muted small">No messages yet. Ask about the home or the stay here.</p> :
          msgs.map((m) => <div key={m.id} className={`hc-msg${m.mine ? " me" : ""}`}><p>{m.body}</p><time>{ago(m.created_at)}{m.hidden ? " · details hidden" : ""}</time></div>)}
        <div ref={end} />
      </div>
      <div className="hc-compose">
        <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message…" aria-label="Message" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(); }} />
        <button className="ib-send" onClick={send} disabled={busy || !text.trim()} aria-label="Send"><Icon name="send" size={16} /></button>
      </div>
      <HiddenHint text={text} />
      {err && <p className="callout small">{err}</p>}
    </div>
  );
}

function Stars({ value, set, size = 24, label }: { value: number; set: (n: number) => void; size?: number; label: string }) {
  return <div className="hc-stars" role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} className={n <= value ? "on" : ""} onClick={() => set(n)}><Icon name="star" size={size} /></button>)}</div>;
}

/** Each host reviews the other once the guest has confirmed, like guests and hosts do on booking sites. */
export function Review({ offerId, who, asLister, onDone }: { offerId: string; who: string; asLister?: boolean; onDone: (published: boolean) => void }) {
  const [stars, setStars] = useState(0), [comment, setComment] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [asp, setAsp] = useState<Record<string, number>>({}), [again, setAgain] = useState<boolean | null>(null);
  async function go() {
    setBusy(true); setErr("");
    try { const r = await api<{ published: boolean }>(`/api/connect/offers/${offerId}/review`, { body: { stars, comment, again, ...asp } }); onDone(r.published); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="hc-review">
      <b>How was {asLister ? "handing your guest to" : "taking a booking from"} {who}?</b>
      <small className="muted">Your review stays hidden until {who} reviews you too, or {REVIEW_BLIND_DAYS} days pass. You can&apos;t change it after posting.</small>
      <div className="hc-rate-row main"><span>Overall</span><Stars value={stars} set={setStars} size={26} label="Overall rating" /></div>
      {ASPECTS.map((a) => <div key={a.key} className="hc-rate-row"><span>{a.label}<small className="muted">{a.hint}</small></span><Stars value={asp[a.key] ?? 0} set={(n) => setAsp({ ...asp, [a.key]: n })} size={20} label={a.label} /></div>)}
      <div className="hc-rate-row"><span>Would you transfer with them again?</span>
        <div className="ios-seg" role="radiogroup"><button type="button" aria-pressed={again === true} onClick={() => setAgain(true)}>Yes</button><button type="button" aria-pressed={again === false} onClick={() => setAgain(false)}>No</button></div></div>
      <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={`What was it like working with ${who}? Other hosts will read this.`} aria-label="Your review" />
      <HiddenHint text={comment} />
      {err && <p className="callout small">{err}</p>}
      <button className="ios-btn" disabled={!stars || busy} onClick={go}>{busy && <span className="spin" />}Post review · +{POINTS.reviewed.points} points</button>
    </div>
  );
}

type HostReviews = { aspects: Record<string, number | null>; again: number | null; list: { stars: number; comment: string; again: boolean | null; date: string; city: string; role: string; from: { name: string; photo: string | null; id: string | null } }[] };
export function ReviewList({ r }: { r: HostReviews }) {
  if (!r.list.length) return <p className="muted small">No reviews yet. Reviews appear after a transfer, once both hosts have reviewed each other.</p>;
  return (
    <div className="hc-revs">
      <div className="hc-aspects">
        {ASPECTS.map((a) => r.aspects[a.key] != null && <div key={a.key}><span>{a.label}</span><i><em style={{ width: `${(r.aspects[a.key]! / 5) * 100}%` }} /></i><b>{r.aspects[a.key]!.toFixed(1)}</b></div>)}
        {r.again != null && <div><span>Would transfer again</span><i><em style={{ width: `${r.again}%` }} /></i><b>{r.again}%</b></div>}
      </div>
      {r.list.map((x, i) => (
        <div key={i} className="hc-rev">
          <div className="hc-rev-head"><Avatar name={x.from.name} photo={x.from.photo} size={34} /><div className="grow"><b>{x.from.name}</b><small className="muted">{x.role} · {x.city} · {new Date(x.date).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</small></div>
            <span className="hc-rev-stars" aria-label={`${x.stars} out of 5`}>{[1, 2, 3, 4, 5].map((n) => <Icon key={n} name="star" size={13} />).slice(0, x.stars)}</span></div>
          {x.comment && <p>{x.comment}</p>}
          {x.again != null && <small className={x.again ? "hc-good" : "muted"}>{x.again ? "Would transfer with them again" : "Wouldn't transfer with them again"}</small>}
        </div>
      ))}
    </div>
  );
}

/** Another host's profile, with their reviews from other hosts. */
export function HostProfileSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<{ host: HostCard; reviews: HostReviews } | null>(null), [err, setErr] = useState("");
  useEffect(() => { api<{ host: HostCard; reviews: HostReviews }>(`/api/connect/hosts/${id}`).then(setD).catch((e) => setErr(e.message)); }, [id]);
  const h = d?.host;
  return (
    <Sheet title={h?.name ?? "Host profile"} sub={h?.type || "TrustiHost host"} onClose={onClose} wide>
      {err && <p className="callout small">{err}</p>}
      {!h ? <span className="spin" /> : <HostSummary h={h} reviews={d!.reviews} />}
    </Sheet>
  );
}

export function HostSummary({ h, reviews }: { h: NonNullable<HostCard>; reviews: HostReviews }) {
  return (
    <div className="hc-prof-view">
      <div className="hc-prof-top">
        <Avatar name={h.name} photo={h.photo} size={84} />
        <div className="grow">
          <h2>{h.name}{h.verified && <span className="hc-ver" title="Verified TrustiHost host"><Icon name="check" size={12} stroke={3.4} /></span>}</h2>
          {h.tagline && <p className="hc-tagline">{h.tagline}</p>}
          <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}><LevelBadge level={h.level} />{h.type && <span className="ios-pill plain">{h.type}</span>}<small className="muted">On Host Connect since {new Date(h.since).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</small></div>
        </div>
      </div>
      <div className="hc-stats">
        <div><b>{h.rating ? h.rating.toFixed(1) : "–"}</b><small>Rating ({h.reviews})</small></div>
        <div><b>{h.passed ?? 0}</b><small>Passed on</small></div>
        <div><b>{h.received ?? 0}</b><small>Taken</small></div>
        <div><b>{h.points ?? 0}</b><small>Points</small></div>
      </div>
      {h.bio && <div><h3 className="hc-h">About the business</h3><p className="hc-bio">{h.bio}</p></div>}
      {h.cities.length > 0 && <div className="hc-needs">{h.cities.map((c) => <span key={c}>{c}</span>)}</div>}
      <h3 className="hc-h">Reviews from hosts</h3>
      <ReviewList r={reviews} />
    </div>
  );
}

export function Report({ offerId, listingId, onClose }: { offerId?: string; listingId?: string; onClose: () => void }) {
  const [text, setText] = useState(""), [done, setDone] = useState(false), [err, setErr] = useState("");
  async function go() { try { await api("/api/connect/report", { body: { offerId, listingId, text } }); setDone(true); } catch (e) { setErr((e as Error).message); } }
  return (
    <Sheet title="Report a problem" sub="Goes to the TrustiHost team, not the other host" onClose={onClose}>
      {done ? <p className="ob-ok"><Icon name="check" size={16} />Thanks. We&apos;ll look into it and may contact you.</p> : (
        <div className="ob-form">
          <p className="muted small">For example: asking for phone numbers or to deal outside TrustiHost, not honouring a confirmed stay, or not paying a referral fee.</p>
          <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-label="What happened" placeholder="What happened?" />
          {err && <p className="callout small">{err}</p>}
          <div className="ob-actions"><button className="ios-btn ghost" onClick={onClose}>Cancel</button><button className="ios-btn" disabled={!text.trim()} onClick={go}>Send report</button></div>
        </div>
      )}
    </Sheet>
  );
}

export const ReasonTag = ({ r }: { r: string }) => <span className="ios-pill plain">{reasonLabel(r)}</span>;
