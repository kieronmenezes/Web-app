"use client";
import { useEffect, useRef, useState } from "react";
import StaffGate, { type Account } from "@/components/StaffGate";
import MaintenanceTabs from "@/components/MaintenanceTabs";
import { api } from "@/components/client";

type Prop = { id: string; name: string; slug: string; city: string; active: boolean; open_issues: number; code?: string | null; kind?: string; building?: string };
type Building = { id: string; name: string; slug: string; code: string; city: string; rooms: number };

export default function GuestViewPage() {
  return <StaffGate>{(me, _s, account) => <main className="wrap"><div className="wide"><MaintenanceTabs /><GuestView account={account} isAdmin={me.is_admin} /></div></main>}</StaffGate>;
}

function GuestView({ account, isAdmin }: { account: Account; isAdmin: boolean }) {
  const [props, setProps] = useState<Prop[] | null>(null);
  const [err, setErr] = useState("");
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [roomCodes, setRoomCodes] = useState(false);
  const [shown, setShown] = useState("/report");
  const [copied, setCopied] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin((account.address || window.location.origin).replace(/\/$/, "")); }, [account.address]);
  useEffect(() => { api<{ properties: Prop[] }>("/api/staff/properties").then((d) => setProps(d.properties.filter((p) => p.active))).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { api<{ buildings: Building[] }>("/api/staff/buildings").then((d) => setBuildings(d.buildings)).catch(() => {}); }, []);
  const inBuilding = (p: Prop) => p.kind === "room" && !!p.building?.trim() && buildings.some((b) => b.name.toLowerCase() === p.building!.trim().toLowerCase());
  const hiddenRooms = (props ?? []).filter(inBuilding).length;

  const show = (path: string) => { setShown(path); if (frame.current) frame.current.src = path; window.scrollTo({ top: 0, behavior: "smooth" }); };
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); setCopied(text); setTimeout(() => setCopied(""), 1800); } catch { /* clipboard blocked */ } };
  const searchLink = `${origin}/report`;

  return (<>
    <div className="field" style={{ gap: 4 }}>
      <span className="label">Maintenance portal</span>
      <h1>Guest maintenance view</h1>
      <p className="muted">This is exactly what your guests see. They scan the QR code in the property, or search for the listing by name, then report the problem with photos or videos. The AI assistant helps first, and anything it can&apos;t fix lands in your Team queue.</p>
    </div>

    <div className="gv">
      <div className="gv-phone-wrap">
        <div className="gv-bar">
          <button className="btn small" aria-pressed={shown === "/report"} onClick={() => show("/report")}>Search page</button>
          <button className="btn small" onClick={() => frame.current && (frame.current.src = shown)}>Start again</button>
          <a className="btn small" href={shown} target="_blank" rel="noopener">Open full screen</a>
        </div>
        <div className="gv-phone">
          <iframe ref={frame} src="/report" title="Guest maintenance page preview" />
        </div>
        <p className="muted small" style={{ textAlign: "center" }}>Live preview. A report sent here is real and appears in your Team queue.</p>
      </div>

      <div className="gv-side">
        <section className="panel">
          <h3>1. Guests scan the QR code</h3>
          <p className="muted small">Each listing has its own QR code. Print it on a sign in the property (by the fuse box, on the fridge or in the welcome book). Scanning it skips the search and opens that property&apos;s report page.</p>
          {err && <p className="callout">{err}</p>}
          {buildings.length > 0 && <>
            <h4 className="gv-sub">Buildings: one QR code for every room</h4>
            <p className="muted small">Print one sign for the whole building (the lobby, stairs or each door). Guests scan it, tap their room, and report the problem for that room. Rooms added to the building later appear automatically.</p>
            <div className="gv-props">{buildings.map((b) => (
              <div key={b.id} className="gv-prop">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/qr/building/${b.slug}`} alt={`QR code for ${b.name}`} width={64} height={64} loading="lazy" />
                <div className="grow" style={{ minWidth: 0 }}>
                  <b>{b.name}</b>
                  <div className="muted small">{b.rooms} room{b.rooms === 1 ? "" : "s"}{b.city ? ` · ${b.city}` : ""} · Stay code <b className="mono">{b.code}</b></div>
                  <div className="row" style={{ gap: 6, marginTop: 6 }}>
                    <button className="btn small" aria-pressed={shown === `/b/${b.slug}`} onClick={() => show(`/b/${b.slug}`)}>Preview</button>
                    <a className="btn small" href={`/api/qr/building/${b.slug}?download`}>QR code</a>
                    <a className="btn small" href={`/sign/building/${b.slug}`} target="_blank" rel="noopener">Print sign</a>
                    <button className="btn small" onClick={() => copy(`${origin}/b/${b.slug}`)}>{copied === `${origin}/b/${b.slug}` ? "Copied ✓" : "Copy link"}</button>
                  </div>
                </div>
              </div>
            ))}</div>
            <h4 className="gv-sub">Listings</h4>
          </>}
          {!props ? <p className="muted small">Loading listings…</p> : props.length === 0 ? (
            <div className="empty">No listings shown to guests yet. {isAdmin ? <a href="/staff/properties">Add a listing</a> : "Ask an admin to add them."}</div>
          ) : (
            <div className="gv-props">
              {props.filter((p) => roomCodes || !inBuilding(p)).map((p) => (
                <div key={p.id} className="gv-prop">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/qr/${p.slug}`} alt={`QR code for ${p.name}`} width={64} height={64} loading="lazy" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <b>{p.name}</b>
                    <div className="muted small">{p.city}{p.open_issues ? ` · ${p.open_issues} open` : ""}{p.code && <> · Stay code <b className="mono">{p.code}</b></>}</div>
                    <div className="row" style={{ gap: 6, marginTop: 6 }}>
                      <button className="btn small" aria-pressed={shown === `/p/${p.slug}`} onClick={() => show(`/p/${p.slug}`)}>Preview</button>
                      <a className="btn small" href={`/api/qr/${p.slug}?download`}>QR code</a>
                      <a className="btn small" href={`/sign/${p.slug}`} target="_blank" rel="noopener">Print sign</a>
                      <button className="btn small" onClick={() => copy(`${origin}/p/${p.slug}`)}>{copied === `${origin}/p/${p.slug}` ? "Copied ✓" : "Copy link"}</button>
                    </div>
                  </div>
                </div>
              ))}
              {hiddenRooms > 0 && <button type="button" className="linkish small" onClick={() => setRoomCodes(!roomCodes)}>{roomCodes ? "Hide the rooms' own QR codes" : `Show each room's own QR code (${hiddenRooms})`}</button>}
            </div>
          )}
        </section>

        <section className="panel">
          <h3>2. Or they type the stay code</h3>
          <p className="muted small">Guests without the QR code go to this address and type the 4-letter stay code shown next to each listing (it&apos;s also on the printed sign), or search by name, street or town. Put the code in your check-in message or house manual.</p>
          <div className="gv-link">
            <span className="mono">{searchLink.replace(/^https?:\/\//, "")}</span>
            <button className="btn small" onClick={() => copy(searchLink)}>{copied === searchLink ? "Copied ✓" : "Copy"}</button>
          </div>
        </section>

        <section className="panel">
          <h3>3. What happens next</h3>
          <ol className="gv-steps">
            <li><b>Guest reports it</b><span>Name and language, type of problem, photos or videos, and a description.</span></li>
            <li><b>AI helps first</b><span>Safe step-by-step fixes in the guest&apos;s language, using your listing notes.</span></li>
            <li><b>Your team takes over</b><span>If it&apos;s still broken, it goes to the Team queue and your team gets a text alert.</span></li>
            <li><b>Guest follows progress</b><span>Live status, chat with the technician, &quot;after&quot; photos and a rating.</span></li>
          </ol>
        </section>
      </div>
    </div>
  </>);
}
