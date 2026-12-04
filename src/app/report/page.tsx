"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Header from "@/components/Header";
import { api, savedReports, forgetReports, ago, ticket, type SavedReport } from "@/components/client";

type Prop = { name: string; slug: string; city: string };
type City = { city: string; n: number };
const CODE_CHARS = /[A-HJ-NP-Z2-9]/;

/** Remembered when a guest opens a property's page, so next time it's one tap. */
function lastProperty(): Prop | null {
  try { const v = JSON.parse(localStorage.getItem("th_last_prop") || "null"); return v && v.slug ? v : null; } catch { return null; }
}

function PropCard({ p }: { p: Prop }) {
  return (
    <Link className="find-card" href={`/p/${p.slug}`}>
      <span className="find-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5h4v5" /></svg></span>
      <span className="grow"><b>{p.name}</b>{p.city && <span className="muted small">{p.city}</span>}</span>
      <span className="find-go" aria-hidden="true">›</span>
    </Link>
  );
}

function CodeBoxes({ onDone, busy }: { onDone: (code: string) => void; busy: boolean }) {
  const [chars, setChars] = useState(["", "", "", ""]);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  function put(i: number, raw: string) {
    const got = raw.toUpperCase().split("").filter((c) => CODE_CHARS.test(c));
    if (!got.length) { const n = [...chars]; n[i] = ""; setChars(n); return; }
    const n = [...chars];
    let j = i;
    for (const c of got) { if (j > 3) break; n[j++] = c; }
    setChars(n);
    if (j <= 3) refs.current[j]?.focus(); else refs.current[3]?.blur();
    if (n.every(Boolean)) onDone(n.join(""));
  }
  return (
    <div className="code-boxes" role="group" aria-label="Stay code, 4 characters">
      {chars.map((c, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} value={c} disabled={busy}
          inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={4}
          aria-label={`Character ${i + 1}`} id={i === 0 ? "code" : undefined}
          onChange={(e) => put(i, e.target.value)}
          onKeyDown={(e) => { if (e.key === "Backspace" && !chars[i] && i > 0) { const n = [...chars]; n[i - 1] = ""; setChars(n); refs.current[i - 1]?.focus(); e.preventDefault(); } }}
          onPaste={(e) => { e.preventDefault(); put(0, e.clipboardData.getData("text")); }}
          onFocus={(e) => e.target.select()} />
      ))}
    </div>
  );
}

export default function ReportHome() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [props, setProps] = useState<Prop[] | null>(null);
  const [err, setErr] = useState("");
  const [mine, setMine] = useState<SavedReport[]>([]);
  const [last, setLast] = useState<Prop | null>(null);
  const [codeMsg, setCodeMsg] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeKey, setCodeKey] = useState(0);
  const [cities, setCities] = useState<{ cities: City[]; total: number; host: string | null } | null>(null);
  const [city, setCity] = useState("");
  const [inCity, setInCity] = useState<Prop[] | null>(null);
  const [hostAll, setHostAll] = useState<Prop[] | null>(null);

  useEffect(() => {
    // In the team's preview (an embedded frame) show what a new guest sees, not this browser's own reports.
    if (window.self === window.top) { setMine(savedReports().slice(0, 1)); setLast(lastProperty()); }
    api<{ cities: City[]; total: number; host: string | null }>("/api/properties?cities=1").then((d) => {
      setCities(d);
      if (d.host && d.total <= 60) api<{ properties: Prop[] }>("/api/properties?all=1").then((r) => setHostAll(r.properties)).catch(() => {});
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setProps(null); return; }
    const t = setTimeout(() => {
      api<{ properties: Prop[] }>(`/api/properties?q=${encodeURIComponent(q.trim())}`).then((d) => { setProps(d.properties); setErr(""); }).catch((e) => setErr(e.message));
    }, 180);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!city) { setInCity(null); return; }
    setInCity(null);
    api<{ properties: Prop[] }>(`/api/properties?city=${encodeURIComponent(city)}`).then((d) => setInCity(d.properties)).catch((e) => setErr(e.message));
  }, [city]);

  async function tryCode(code: string) {
    setCodeBusy(true); setCodeMsg("");
    try {
      const d = await api<{ properties: Prop[]; building?: { name: string; slug: string } | null }>(`/api/properties?code=${code}`);
      if (d.building) { setCodeMsg(`Found it: ${d.building.name}`); router.push(`/b/${d.building.slug}`); return; }
      if (d.properties[0]) { setCodeMsg(`Found it: ${d.properties[0].name}`); router.push(`/p/${d.properties[0].slug}`); return; }
      setCodeMsg("That code doesn't match a property. Check it on the sign or in your check-in message.");
      setCodeKey((k) => k + 1);
    } catch (e) { setCodeMsg((e as Error).message); }
    finally { setCodeBusy(false); }
  }

  const showBrowse = cities && cities.cities.length > 1 && !hostAll;

  return (
    <>
      <Header />
      <main className="wrap">
        <div className="col ios find-page">
          <div className="hero-band">
            <span className="label">Guest support</span>
            <h1>Something not working at your stay?</h1>
            <p>Find your property, tap what&apos;s wrong, and we&apos;ll help you fix it, or send someone who can.</p>
          </div>

          {last && (
            <Link className="find-last" href={`/p/${last.slug}`}>
              <span className="muted small">Still staying here?</span>
              <b>{last.name}</b>
              {last.city && <span className="muted small">{last.city}</span>}
              <span className="btn primary small">Get help here</span>
            </Link>
          )}

          {hostAll && hostAll.length > 0 && (
            <section className="panel">
              <h3>Where are you staying?</h3>
              <p className="muted small">Tap your property{cities?.host ? ` with ${cities.host}` : ""}.</p>
              <div className="find-grid">{hostAll.map((p) => <PropCard key={p.slug} p={p} />)}</div>
            </section>
          )}

          <section className="panel find-code">
            <h3>{hostAll ? "Or enter your stay code" : "Enter your stay code"}</h3>
            <p className="muted small">It&apos;s the 4 letters and numbers on the sign in your property, under the QR code, and in your check-in message.</p>
            <CodeBoxes key={codeKey} onDone={tryCode} busy={codeBusy} />
            {codeBusy && <p className="muted small"><span className="spin" /> Looking it up…</p>}
            {codeMsg && <p className={codeMsg.startsWith("Found") ? "muted small" : "callout"}>{codeMsg}</p>}
          </section>

          <section className="panel">
            <h3>No code? Search for it</h3>
            <div className="field"><label htmlFor="find">Property name, street, town or postcode</label>
              <div className="find-search">
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
                <input id="find" type="search" autoComplete="off" enterKeyHint="search" value={q} onChange={(e) => { setQ(e.target.value); setCity(""); }} placeholder="Just a few letters, e.g. harb" />
              </div></div>
            {err && <p className="callout">{err}</p>}
            {props && props.length === 0 && <p className="muted small">No matching properties yet. Try fewer letters, the street name, or the town.</p>}
            {props && props.length > 0 && <div className="find-grid">{props.map((p) => <PropCard key={p.slug} p={p} />)}</div>}

            {showBrowse && !props && (<>
              <span className="flabel">Or pick your town</span>
              <div className="chips">{cities!.cities.map((c) => (
                <button key={c.city} type="button" className="chip" aria-pressed={city === c.city} onClick={() => setCity(city === c.city ? "" : c.city)}>{c.city} <span className="muted">{c.n}</span></button>
              ))}</div>
              {city && !inCity && <p className="muted small">Loading…</p>}
              {inCity && <div className="find-grid">{inCity.map((p) => <PropCard key={p.slug} p={p} />)}</div>}
            </>)}
          </section>

          {mine[0] && (
            <section className="panel find-mine">
              <div className="row" style={{ alignItems: "center" }}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <span className="muted small">Your report on this phone · {ago(new Date(mine[0].at))}</span>
                  <b style={{ display: "block" }}>{ticket(mine[0].ref ?? 0)} · {mine[0].property}</b>
                </div>
                <Link className="btn primary small" href={`/i/${mine[0].id}#t=${mine[0].token}`}>Open</Link>
              </div>
              <button className="linkish small" style={{ alignSelf: "flex-start" }} onClick={() => { forgetReports(); setMine([]); setLast(null); }}>Not yours? Remove it from this phone</button>
            </section>
          )}
          <p className="muted small" style={{ textAlign: "center" }}>Run holiday lets? <Link href="/">See how TrustiHost works</Link></p>
        </div>
      </main>
    </>
  );
}
