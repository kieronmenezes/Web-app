"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api, shrinkPhoto } from "@/components/client";
import { confirmBox } from "@/lib/dialog";
import { confetti, confettiRain } from "@/lib/confetti";
import PinMap from "@/components/PinMap";
import { BED_TYPES, EVERYDAY, PROPERTY_TYPES, SAFETY, STANDOUT, WINDOWS, blank, type BedType, type Kind, type WizardData } from "@/lib/add-property";

/**
 * Add a property or a room, one question at a time. TrustiHost AI finds what's around the address, suggests a name,
 * writes the description and house rules, and suggests prices; the host checks and changes everything before saving.
 */

type Photo = { id: string; blob: Blob; url: string; caption: string };
type Step = { id: string; section: 0 | 1 | 2 | 3; skip?: boolean };
const SYM = { GBP: "£", EUR: "€", USD: "$" } as const;
const SECTIONS = ["", "About your property", "Availability rules", "Pricing"];

export default function AddPropertyPage() {
  return <StaffGate>{(me) => me.is_admin
    ? <Suspense fallback={null}><Wizard /></Suspense>
    : <main className="wrap"><div className="card"><h1>Only admins can add listings</h1><p className="muted">Ask the owner of your TrustiHost account to add it.</p></div></main>}</StaffGate>;
}

function Wizard() {
  const router = useRouter();
  const sp = useSearchParams();
  const kind: Kind = sp.get("type") === "room" ? "room" : "property";
  const noun = kind === "room" ? "room" : "property";
  const store = `th-add-${kind}`;
  const [d, setD] = useState<WizardData>(() => blank(kind, sp.get("building") ?? ""));
  const [at, setAt] = useState(0);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [fromBuilding, setFromBuilding] = useState(false);
  const [buildings, setBuildings] = useState<string[]>([]);
  const [newBuilding, setNewBuilding] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  const [ownName, setOwnName] = useState(false);
  const [busy, setBusy] = useState<{ lines: string[]; done: number } | null>(null);
  const [err, setErr] = useState("");
  const [suggested, setSuggested] = useState<{ min_stay: number; max_stay: number; nightly: number; weekend: number } | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [captioning, setCaptioning] = useState(false);
  const [done, setDone] = useState<{ id: string } | null>(null);
  const areaFor = useRef(""), area = useRef<Promise<unknown> | null>(null), suggestRun = useRef<Promise<unknown> | null>(null);
  const top = useRef<HTMLDivElement>(null);

  // Pick up where the host left off on this device (photos aren't kept).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(store) ?? "null");
      if (saved?.d?.kind === kind) { setD({ ...blank(kind), ...saved.d }); setAt(saved.at ?? 0); setFromBuilding(!!saved.fromBuilding); setNames(saved.names ?? []); }
    } catch { /* start fresh */ }
    if (kind === "room") api<{ buildings: { name: string }[] }>("/api/staff/buildings").then((r) => setBuildings(r.buildings.map((b) => b.name))).catch(() => {});
  }, [kind, store]);
  useEffect(() => { try { localStorage.setItem(store, JSON.stringify({ d, at, fromBuilding, names })); } catch { /* private mode */ } }, [d, at, fromBuilding, names, store]);

  const set = (p: Partial<WizardData>) => setD((x) => ({ ...x, ...p }));
  const call = <T,>(action: string, extra: Record<string, unknown> = {}, data = d) => api<T>("/api/staff/properties/wizard", { body: { action, data, ...extra } });
  // An address picked from the search (or the host's own location) already has its exact pin.
  // One key per walkthrough: pressing Finish twice (or a retry) can't create two listings.
  const requestId = useRef(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `w${Date.now()}${Math.random().toString(36).slice(2)}`);
  const picked = useRef<{ key: string; pin: { lat: number; lng: number }; area: string } | null>(null);
  const pickKey = (a: WizardData["address"]) => [a.line1, a.city, a.postcode].join("|").toLowerCase();
  const pick = (f: Found) => {
    const address = { ...d.address, line1: f.line1 || d.address.line1, city: f.city || d.address.city, postcode: f.postcode || d.address.postcode };
    picked.current = { key: pickKey(address), pin: { lat: f.lat, lng: f.lng }, area: f.area };
    set({ address, pin: { lat: f.lat, lng: f.lng }, area: d.area || f.area });
  };

  const steps: Step[] = useMemo(() => {
    const room = kind === "room";
    const hide = room && fromBuilding;
    return [
      { id: "intro", section: 0 }, { id: "special", section: 1 }, { id: "open-about", section: 1 },
      { id: "building", section: 1, skip: !room }, { id: "place", section: 1, skip: room }, { id: "type", section: 1, skip: room },
      { id: "address", section: 1, skip: hide }, { id: "pin", section: 1, skip: hide }, { id: "neighbourhood", section: 1, skip: hide },
      { id: "around", section: 1, skip: hide }, { id: "directions", section: 1, skip: hide },
      { id: "photos", section: 1 }, { id: "details", section: 1 }, { id: "beds", section: 1 }, { id: "sofa", section: 1 },
      { id: "everyday", section: 1 }, { id: "standout", section: 1 }, { id: "safety", section: 1 },
      { id: "name", section: 1 }, { id: "describe", section: 1 },
      { id: "open-rules", section: 2 }, { id: "stay", section: 2 }, { id: "window", section: 2 }, { id: "approve", section: 2 },
      { id: "allowed", section: 2 }, { id: "quiet", section: 2 }, { id: "rules", section: 2 },
      { id: "open-price", section: 3 }, { id: "price", section: 3 }, { id: "fees", section: 3 },
    ].filter((s) => !s.skip) as Step[];
  }, [kind, fromBuilding]);
  const i = Math.min(at, steps.length - 1);
  const step = steps[i];
  const last = i === steps.length - 1;

  useEffect(() => { top.current?.scrollTo({ top: 0 }); setErr(""); }, [i]);

  // Waits for an AI job while ticking through its steps in a pop-up.
  async function working<T>(lines: string[], job: Promise<T>): Promise<T> {
    setBusy({ lines, done: 0 });
    let n = 0;
    const tick = setInterval(() => { n = Math.min(lines.length - 1, n + 1); setBusy((b) => (b ? { ...b, done: n } : b)); }, 2200);
    try { return await job; } finally { clearInterval(tick); setBusy({ lines, done: lines.length }); await new Promise((r) => setTimeout(r, 350)); setBusy(null); }
  }

  const areaKey = (x: WizardData) => pickKey(x.address);
  // The area texts take a while (they search the web), so they start as soon as the address is known.
  function startArea(data: WizardData) {
    if (areaFor.current === areaKey(data) && area.current) return area.current;
    areaFor.current = areaKey(data);
    area.current = call<{ area: Record<string, string> | null }>("area", {}, data).then((r) => {
      if (r.area) setD((x) => ({ ...x,
        neighbourhood: x.neighbourhood || r.area!.neighbourhood, getting_around: x.getting_around || r.area!.getting_around,
        by_car: x.by_car || r.area!.by_car, by_air: x.by_air || r.area!.by_air, by_train: x.by_train || r.area!.by_train }));
    }).catch(() => {});
    return area.current;
  }

  function invalid(): string {
    switch (step.id) {
      case "building": return d.building.trim() ? "" : "Choose a building, or add a new one.";
      case "place": return d.place ? "" : "Choose one.";
      case "type": return d.type ? "" : "Choose the type of property.";
      case "address": return d.address.line1.trim() && (d.address.postcode.trim() || d.address.city.trim()) ? "" : "Add the street address and a postcode or town.";
      case "name": return d.name.trim() ? "" : "Field is required. Pick a name or write your own.";
      case "describe": return d.summary.trim() ? "" : "Add a short description.";
      case "stay": return d.min_stay >= 1 && d.max_stay >= d.min_stay ? "" : "The longest stay can't be shorter than the shortest.";
      case "price": return d.nightly && d.nightly > 0 ? "" : "Add a nightly rate.";
      default: return "";
    }
  }

  async function next() {
    const bad = invalid();
    if (bad) { setErr(bad); return; }
    setErr("");
    try {
      if (step.id === "building") {
        const r = await call<{ info: (Partial<WizardData> & { id: string }) | null }>("building");
        if (r.info && r.info.address?.line1) {
          setFromBuilding(true);
          setD((x) => ({ ...x, address: r.info!.address!, pin: r.info!.pin ?? null, area: r.info!.area ?? "", neighbourhood: r.info!.neighbourhood ?? "",
            getting_around: r.info!.getting_around ?? "", by_car: r.info!.by_car ?? "", by_air: r.info!.by_air ?? "", by_train: r.info!.by_train ?? "" }));
          // The address steps drop out, so the step after this one is photos.
          setAt(i + 1);
          return;
        }
        setFromBuilding(false);
      }
      if (step.id === "address") {
        const p = picked.current && picked.current.key === pickKey(d.address) ? picked.current : null;
        const r: { pin: { lat: number; lng: number; area: string } | null } = p ? { pin: { ...p.pin, area: p.area } } : await working(["Finding the address on the map", "Gathering data about your area", "Finding nearby highlights and transport"],
          call<{ pin: { lat: number; lng: number; area: string } | null }>("locate"));
        const data = { ...d, pin: r.pin ? { lat: r.pin.lat, lng: r.pin.lng } : null, area: d.area || r.pin?.area || "" };
        setD(data);
        startArea(data);
      }
      if (step.id === "directions" || step.id === "around" || step.id === "neighbourhood") { /* edits only */ }
      if (step.id === "pin" && area.current) {
        const empty = !d.neighbourhood && !d.getting_around;
        if (empty) await working(["Gathering data about your area", "Finding nearby highlights and transport", "Writing about the neighbourhood"], area.current);
      }
      if (step.id === "safety" && !names.length) {
        const r = await working(["Analysing your property details", "Thinking of names guests will remember"], call<{ names: string[] }>("names"));
        setNames(r.names);
        if (!r.names.length) setOwnName(true);
      }
      if (step.id === "name" && (!d.summary || !touched.summary)) {
        const r = await working(["Analysing your property details", "Writing your description"], call<{ text: string | null }>("describe"));
        if (r.text) set({ summary: r.text });
      }
      if (step.id === "open-rules" && !suggestRun.current) {
        suggestRun.current = call<{ suggest: typeof suggested }>("suggest").then((r) => {
          if (!r.suggest) return;
          setSuggested(r.suggest);
          setD((x) => ({ ...x,
            min_stay: touched.stay ? x.min_stay : r.suggest!.min_stay, max_stay: touched.stay ? x.max_stay : r.suggest!.max_stay,
            nightly: x.nightly ?? r.suggest!.nightly, weekend: x.weekend ?? r.suggest!.weekend }));
        }).catch(() => {});
        await working(["Analysing your property details", "Looking at similar homes nearby"], Promise.race([suggestRun.current, new Promise((r) => setTimeout(r, 25000))]));
      }
      if (step.id === "quiet" && (!d.rules || !touched.rules)) {
        const r = await working(["Analysing your property details", "Reviewing house rules from similar homes", "Writing house rules for your guests"], call<{ text: string | null }>("rules"));
        if (r.text) set({ rules: r.text });
      }
      if (last) return finish();
      setAt(i + 1);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function finish() {
    try {
      const r = await working(["Saving your " + noun, photos.length ? `Adding ${photos.length} photo${photos.length === 1 ? "" : "s"}` : "Setting up its guest page", "Getting it ready"],
        (async () => {
          const made = await call<{ id: string }>("create", { requestId: requestId.current });
          for (const p of photos) {
            const f = new FormData();
            f.append("photo", new File([p.blob], "photo.jpg", { type: "image/jpeg" }));
            f.append("caption", p.caption);
            await api(`/api/staff/properties/${made.id}/photos`, { method: "POST", form: f }).catch(() => {});
          }
          return made;
        })());
      try { localStorage.removeItem(store); } catch { /* fine */ }
      setDone(r);
      requestAnimationFrame(() => { confettiRain(); confetti(undefined, window.innerHeight * 0.35, 60); });
    } catch (e) { setErr((e as Error).message); }
  }

  async function close() {
    if (i > 0 && !(await confirmBox(`Your answers are kept on this device, so you can carry on later.`, { title: `Leave adding this ${noun}?`, ok: "Leave", cancel: "Keep going" }))) return;
    router.push(kind === "room" ? "/staff/properties?type=rooms" : "/staff/properties");
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = Math.max(0, 40 - photos.length);
    const add: Photo[] = [];
    for (const f of [...files].slice(0, room)) {
      if (!f.type.startsWith("image/")) continue;
      try { const blob = await shrinkPhoto(f, 1600, 0.84); add.push({ id: Math.random().toString(36).slice(2), blob, url: URL.createObjectURL(blob), caption: "" }); } catch { /* skip unreadable files */ }
    }
    setPhotos((p) => [...p, ...add]);
    if (!add.length) return;
    // Small copies go to TrustiHost AI for captions; the host can change them.
    setCaptioning(true);
    try {
      const images = await Promise.all(add.slice(0, 12).map(async (p) => {
        const small = await shrinkPhoto(new File([p.blob], "p.jpg", { type: "image/jpeg" }), 640, 0.7);
        const buf = new Uint8Array(await small.arrayBuffer());
        let bin = ""; for (let k = 0; k < buf.length; k += 0x8000) bin += String.fromCharCode(...buf.subarray(k, k + 0x8000));
        return { data: btoa(bin), type: "image/jpeg" };
      }));
      const r = await api<{ captions: string[] }>("/api/staff/properties/wizard", { body: { action: "captions", images } });
      setPhotos((all) => all.map((p) => { const k = add.findIndex((a) => a.id === p.id); return k >= 0 && k < r.captions.length && !p.caption ? { ...p, caption: r.captions[k] } : p; }));
    } catch { /* captions are optional */ } finally { setCaptioning(false); }
  }

  const sym = SYM[d.currency];
  const tick = (key: "amenities" | "standout" | "safety", v: string) => set({ [key]: d[key].includes(v) ? d[key].filter((x) => x !== v) : [...d[key], v] } as Partial<WizardData>);
  const setLayout = (room: number, t: BedType, n: number) => {
    const layout = d.layout.map((r, k) => (k === room ? { ...r, [t]: Math.max(0, Math.min(10, n)) } : r));
    set({ layout, beds: layout.reduce((a, r) => a + Object.values(r).reduce((b, x) => b + (x ?? 0), 0), 0) });
  };
  const setBedrooms = (n: number) => {
    const b = Math.max(kind === "room" ? 1 : 0, Math.min(30, n));
    const layout = Array.from({ length: Math.max(1, b) }, (_, k) => d.layout[k] ?? { Double: 1 });
    set({ bedrooms: b, layout, beds: layout.reduce((a, r) => a + Object.values(r).reduce((x, y) => x + (y ?? 0), 0), 0) });
  };

  if (done) return <Ready id={done.id} d={d} cover={photos[0]?.url ?? null} noun={noun} kind={kind} />;

  return <div className="aw" role="dialog" aria-modal="true" aria-label={`Add ${noun}`}>
    <header className="aw-top">
      <button className="aw-ico" onClick={() => (i > 0 ? setAt(i - 1) : close())} aria-label="Back"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 5l-7 7 7 7" /></svg></button>
      <div className="aw-title"><b>Add {noun}</b>{step.section > 0 && <span>{step.section}. {SECTIONS[step.section].replace("property", noun)}</span>}</div>
      <button className="aw-ico" onClick={close} aria-label="Close"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
      <div className="aw-bar" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={i + 1} aria-label="Progress"><i style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
    </header>

    <div className="aw-body" ref={top}><div className="aw-in" key={step.id}>
      {step.id === "intro" && <>
        <p className="aw-kicker">New {noun}</p>
        <h1>It&apos;s easy to add a {noun} to TrustiHost</h1>
        <p className="aw-lead">About {kind === "room" ? "five" : "ten"} minutes. Everything can be changed later.</p>
        <ol className="aw-plan">
          <li><b>1</b><div><h3>Tell us about it</h3><p>{kind === "room" ? "Which building it's in, its beds, bathroom and photos." : "Where it is, its rooms and beds, photos and amenities."}</p></div></li>
          <li><b>2</b><div><h3>Availability rules</h3><p>How long guests can stay, how bookings are accepted and your house rules.</p></div></li>
          <li><b>3</b><div><h3>Pricing</h3><p>Your nightly and weekend rates and any extra fees.</p></div></li>
        </ol>
        <p className="aw-ai"><Spark /> TrustiHost AI looks up the area, suggests a name and prices, and writes the description and house rules. You check and change anything before it&apos;s saved.</p>
      </>}

      {step.id === "special" && <>
        <h1>What makes your {noun} special?</h1>
        <p className="aw-lead">A sentence or two in your own words. TrustiHost AI uses it when it writes about the {noun}.</p>
        <Speech value={d.special} onChange={(v) => set({ special: v })} placeholder={kind === "room" ? "e.g. Quiet double room with its own shower, five minutes from the station. Shared kitchen with a coffee machine." : "e.g. Bright two-bed flat with a balcony over the park, ten minutes' walk from the beach. Great for families."} />
      </>}

      {step.id === "open-about" && <Opener n={1} title={`Tell us about your ${noun}`} text={kind === "room" ? "Which building it's in, the beds and bathroom, and a few photos." : "Where it is, what kind of place it is, the rooms and beds, and a few photos."} />}

      {step.id === "building" && <>
        <h1>Which building is this room in?</h1>
        <p className="aw-lead">Rooms in the same building share an address, a QR code sign and the area details.</p>
        <div className="aw-opts">
          {buildings.map((b) => <Radio key={b} on={!newBuilding && d.building === b} onClick={() => { setNewBuilding(false); set({ building: b }); }} label={b} />)}
          <Radio on={newBuilding || !buildings.length} onClick={() => { setNewBuilding(true); set({ building: "" }); }} label="A new building" sub="You'll add its address next." />
        </div>
        {(newBuilding || !buildings.length) && <label className="aw-field"><span>Building name</span><input value={d.building} onChange={(e) => set({ building: e.target.value })} placeholder="e.g. 14 Harbour Road" maxLength={120} autoFocus /></label>}
      </>}

      {step.id === "place" && <>
        <h1>What will guests have?</h1>
        <div className="aw-opts">
          <Radio on={d.place === "Entire place"} onClick={() => set({ place: "Entire place" })} label="An entire place" sub="Guests have the whole place to themselves." />
          <Radio on={d.place === "Private room"} onClick={() => set({ place: "Private room" })} label="A private room" sub="Guests sleep in their own room and may share other spaces." />
          <Radio on={d.place === "Shared room"} onClick={() => set({ place: "Shared room" })} label="A shared room" sub="Guests sleep in a room or common area they share." />
        </div>
        {d.place === "Private room" && <p className="aw-note">Letting several rooms in one building? <Link href="/staff/properties/new?type=room">Add them as rooms</Link> instead. Each extra room is billed at the lower room price.</p>}
      </>}

      {step.id === "type" && <>
        <h1>Which of these best describes it?</h1>
        <div className="aw-grid">{PROPERTY_TYPES.map((t) => <button key={t} className={`aw-tile${d.type === t ? " on" : ""}`} aria-pressed={d.type === t} onClick={() => set({ type: t })}>{t}</button>)}</div>
      </>}

      {step.id === "address" && <>
        <h1>Where is the {kind === "room" ? "building" : noun}?</h1>
        <p className="aw-lead">Guests only see the exact address once they&apos;ve booked.</p>
        <AddressFinder onPick={pick} />
        <label className="aw-field"><span>Flat, unit or building (optional)</span><input value={d.address.line2} onChange={(e) => set({ address: { ...d.address, line2: e.target.value } })} placeholder="e.g. Flat 3" autoComplete="address-line2" /></label>
        <label className="aw-field"><span>Street address</span><input value={d.address.line1} onChange={(e) => set({ address: { ...d.address, line1: e.target.value } })} placeholder="e.g. 15 Pangbourne Street" autoComplete="address-line1" /></label>
        <div className="aw-two">
          <label className="aw-field"><span>Town or city</span><input value={d.address.city} onChange={(e) => set({ address: { ...d.address, city: e.target.value } })} autoComplete="address-level2" /></label>
          <label className="aw-field"><span>Postcode</span><input value={d.address.postcode} onChange={(e) => set({ address: { ...d.address, postcode: e.target.value.toUpperCase() } })} autoComplete="postal-code" /></label>
        </div>
        {/^[A-Z]{1,2}\d[A-Z\d]?$/i.test(d.address.postcode.trim()) && <p className="aw-hint">That&apos;s only the first half of the postcode. Add the rest (like <b>{d.address.postcode.trim()} 8AB</b>), or search for the address above to fill it in.</p>}
      </>}

      {step.id === "pin" && <Pin d={d} set={set} onPick={pick} />}

      {step.id === "neighbourhood" && <AiText title="About the neighbourhood" lead="Written by TrustiHost AI from what's near the address. Change anything that isn't right." value={d.neighbourhood} onChange={(v) => set({ neighbourhood: v })} label="Neighbourhood" />}
      {step.id === "around" && <AiText title="Getting around" lead="How guests get about: stations, buses and walking." value={d.getting_around} onChange={(v) => set({ getting_around: v })} label="Getting around" />}
      {step.id === "directions" && <>
        <h1>Getting there</h1>
        <p className="aw-lead">Directions for guests arriving by car, plane or train. Change anything that isn&apos;t right.</p>
        <label className="aw-field"><span>By car</span><textarea rows={4} value={d.by_car} onChange={(e) => set({ by_car: e.target.value })} /></label>
        <label className="aw-field"><span>From the airport</span><textarea rows={4} value={d.by_air} onChange={(e) => set({ by_air: e.target.value })} /></label>
        <label className="aw-field"><span>By train</span><textarea rows={4} value={d.by_train} onChange={(e) => set({ by_train: e.target.value })} /></label>
      </>}

      {step.id === "photos" && <>
        <h1>Add some photos</h1>
        <p className="aw-lead">Booking sites look best with at least 6. The first photo is the cover. TrustiHost AI writes a caption for each one.</p>
        <label className="aw-drop"><input type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} /><Plus /> <b>Choose photos</b><span>JPG, PNG or WebP · {photos.length} added</span></label>
        {captioning && <p className="aw-note"><Spinner /> Writing captions…</p>}
        <ul className="aw-photos">{photos.map((p, k) => <li key={p.id}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.url} alt={p.caption || `Photo ${k + 1}`} />
          {k === 0 && <em>Cover</em>}
          <input value={p.caption} placeholder="Caption" maxLength={140} onChange={(e) => setPhotos((all) => all.map((x) => (x.id === p.id ? { ...x, caption: e.target.value } : x)))} aria-label={`Caption for photo ${k + 1}`} />
          <div className="aw-ph-act">
            {k > 0 && <button onClick={() => setPhotos((all) => [p, ...all.filter((x) => x.id !== p.id)])}>Make cover</button>}
            <button onClick={() => setPhotos((all) => all.filter((x) => x.id !== p.id))}>Remove</button>
          </div>
        </li>)}</ul>
        {photos.length > 0 && photos.length < 6 && <p className="aw-note">{6 - photos.length} more would be ideal. You can also add photos later.</p>}
      </>}

      {step.id === "details" && <>
        <h1>{kind === "room" ? "The key details" : "Share the key details"}</h1>
        <Counter label="Guests" sub="The most people who can stay." value={d.guests} min={1} max={50} on={(n) => set({ guests: n })} />
        {kind === "property" && <Counter label="Bedrooms" value={d.bedrooms} min={0} max={30} on={setBedrooms} />}
        {kind === "property" && <Counter label="Bathrooms" value={d.bathrooms} min={0} max={30} on={(n) => set({ bathrooms: n })} />}
        {kind === "room" && <>
          <h3 className="aw-h3">Bathroom</h3>
          <div className="aw-opts">{["Private en-suite", "Private, outside the room", "Shared"].map((b) => <Radio key={b} on={d.bathroom_type === b} onClick={() => set({ bathroom_type: b })} label={b} />)}</div>
        </>}
      </>}

      {step.id === "beds" && <>
        <h1>{kind === "room" ? "Which beds are in the room?" : "Which beds are in each bedroom?"}</h1>
        <p className="aw-lead">{d.beds} bed{d.beds === 1 ? "" : "s"} in total.</p>
        {d.layout.slice(0, kind === "room" ? 1 : Math.max(1, d.bedrooms)).map((r, k) => <section key={k} className="aw-room">
          <h3>{kind === "room" ? "The room" : d.bedrooms ? `Bedroom ${k + 1}` : "Sleeping area"}</h3>
          {BED_TYPES.map((t) => <Counter key={t} label={t === "Cot" ? "Cot" : `${t} bed`} value={r[t] ?? 0} min={0} max={10} on={(n) => setLayout(k, t, n)} small />)}
        </section>)}
      </>}

      {step.id === "sofa" && <>
        <h1>Is there a sofa bed?</h1>
        <div className="aw-opts"><Radio on={d.sofa_bed} onClick={() => set({ sofa_bed: true })} label="Yes" /><Radio on={!d.sofa_bed} onClick={() => set({ sofa_bed: false })} label="No" /></div>
      </>}

      {step.id === "everyday" && <Ticks title="Which everyday amenities are there?" items={EVERYDAY} on={d.amenities} toggle={(v) => tick("amenities", v)} />}
      {step.id === "standout" && <Ticks title="Any stand-out features?" lead="These help the listing catch a guest's eye." items={STANDOUT} on={d.standout} toggle={(v) => tick("standout", v)} />}
      {step.id === "safety" && <Ticks title="Which safety items are there?" lead="Booking sites show guests which of these the home has." items={SAFETY} on={d.safety} toggle={(v) => tick("safety", v)} />}

      {step.id === "name" && <>
        <h1>What&apos;s your {noun} called?</h1>
        <p className="aw-lead">The name guests see on booking sites and your booking page.</p>
        <div className="aw-opts">
          {names.map((n) => <Radio key={n} on={!ownName && d.name === n} onClick={() => { setOwnName(false); set({ name: n }); }} label={n} />)}
          <Radio on={ownName || (!!d.name && !names.includes(d.name))} onClick={() => { setOwnName(true); if (names.includes(d.name)) set({ name: "" }); }} label="I'll write my own" />
        </div>
        {(ownName || (!!d.name && !names.includes(d.name)) || !names.length) && <label className="aw-field"><span>Name</span><input value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} autoFocus placeholder={kind === "room" ? "e.g. Room 3 · Double en-suite" : "e.g. Harbour View Flat"} /></label>}
      </>}

      {step.id === "describe" && <>
        <h1>How would you describe your {noun}?</h1>
        <p className="aw-lead">Written by TrustiHost AI from your answers. Change anything you like.</p>
        <label className="aw-field"><span>Description</span><textarea rows={9} value={d.summary} onChange={(e) => { setTouched((t) => ({ ...t, summary: true })); set({ summary: e.target.value }); }} /></label>
        <button className="aw-link" onClick={async () => { const r = await working(["Writing your description"], call<{ text: string | null }>("describe")); if (r.text) { set({ summary: r.text }); setTouched((t) => ({ ...t, summary: false })); } }}><Spark /> Write it again</button>
      </>}

      {step.id === "open-rules" && <Opener n={2} title="Set your availability rules" text="How long guests can stay, how far ahead they can book, how booking requests are handled, and your house rules." />}

      {step.id === "stay" && <>
        <h1>How long can guests stay?</h1>
        <p className="aw-lead">{suggested ? "Suggested by TrustiHost AI from similar homes nearby. Change them to suit you." : "You can set different minimums for particular dates later, in Calendar."}</p>
        <Nights label="Shortest stay" value={d.min_stay} min={1} max={365} on={(n) => { setTouched((t) => ({ ...t, stay: true })); set({ min_stay: n, ...(d.max_stay < n ? { max_stay: n } : {}) }); }} />
        <Nights label="Longest stay" value={d.max_stay} min={Math.max(1, d.min_stay)} max={1000} on={(n) => { setTouched((t) => ({ ...t, stay: true })); set({ max_stay: n }); }} />
      </>}

      {step.id === "window" && <>
        <h1>How far ahead can guests book?</h1>
        <p className="aw-lead">A starting point. You can change it any time in the listing&apos;s Availability settings.</p>
        <div className="aw-opts">{[...WINDOWS].reverse().map((w) => <Radio key={w} on={d.window === w} onClick={() => set({ window: w })} label={w} />)}</div>
      </>}

      {step.id === "approve" && <>
        <h1>How should booking requests be handled?</h1>
        <p className="aw-lead">For direct bookings and Host Connect. This doesn&apos;t change your settings on Airbnb or other booking sites.</p>
        <div className="aw-opts">
          <Radio on={d.approve === "manual"} onClick={() => set({ approve: "manual" })} label="I'll review and approve each booking myself" sub="Every request waits for you. Nothing is confirmed automatically." />
          <Radio on={d.approve === "auto"} onClick={() => set({ approve: "auto" })} label="Accept bookings from verified guests automatically" sub="Guests with verified ID are confirmed straight away." />
        </div>
      </>}

      {step.id === "allowed" && <>
        <h1>What&apos;s allowed at your {noun}?</h1>
        <div className="aw-opts">
          {([["children", "Children", "Aged 2 to 12"], ["infants", "Babies", "Under 2"], ["pets", "Pets", ""], ["smoking", "Smoking", ""], ["events", "Parties and events", ""]] as const).map(([k, l, sub]) =>
            <Check key={k} on={d.allow[k]} onClick={() => set({ allow: { ...d.allow, [k]: !d.allow[k] } })} label={`Allow ${l.toLowerCase()}`} sub={sub} />)}
        </div>
      </>}

      {step.id === "quiet" && <>
        <h1>What are the quiet hours?</h1>
        <div className="aw-row"><span>Starting at</span><input type="time" value={d.quiet_from} onChange={(e) => set({ quiet_from: e.target.value })} aria-label="Quiet hours start" /></div>
        <div className="aw-row"><span>Ending at</span><input type="time" value={d.quiet_to} onChange={(e) => set({ quiet_to: e.target.value })} aria-label="Quiet hours end" /></div>
      </>}

      {step.id === "rules" && <>
        <h1>What are your house rules?</h1>
        <p className="aw-lead">Written by TrustiHost AI from your answers. Guests agree to these when they book.</p>
        <label className="aw-field"><span>House rules</span><textarea rows={11} value={d.rules} onChange={(e) => { setTouched((t) => ({ ...t, rules: true })); set({ rules: e.target.value }); }} /></label>
        <button className="aw-link" onClick={async () => { const r = await working(["Writing house rules for your guests"], call<{ text: string | null }>("rules")); if (r.text) { set({ rules: r.text }); setTouched((t) => ({ ...t, rules: false })); } }}><Spark /> Write them again</button>
      </>}

      {step.id === "open-price" && <Opener n={3} title="Set your pricing" text="Your nightly and weekend rates, and any extra fees." />}

      {step.id === "price" && <>
        <h1>Set your base price</h1>
        <p className="aw-lead">{suggested ? `Suggested by TrustiHost AI from similar homes nearby (${sym}${suggested.nightly} a night, ${sym}${suggested.weekend} at weekends). Change them to suit you.` : "The standard nightly and weekend rates. Set prices for particular dates later, in Calendar."}</p>
        <label className="aw-field"><span>Currency</span><select value={d.currency} onChange={(e) => set({ currency: e.target.value as WizardData["currency"] })}><option value="GBP">£ Pound sterling</option><option value="EUR">€ Euro</option><option value="USD">$ US dollar</option></select></label>
        <Money label="Nightly rate" sym={sym} value={d.nightly} on={(v) => set({ nightly: v })} />
        <Money label="Weekend rate" sub="Friday and Saturday nights." sym={sym} value={d.weekend} on={(v) => set({ weekend: v })} />
      </>}

      {step.id === "fees" && <>
        <h1>Any extra fees? <span className="aw-opt">(optional)</span></h1>
        <Money label="Cleaning fee" sub="Charged once per booking." sym={sym} value={d.cleaning} on={(v) => set({ cleaning: v })} after="per stay" />
        <label className="aw-field"><span>Management fee</span><small>A percentage added to each stay for managing the {noun}.</small><div className="aw-unit pre"><em>%</em><input type="number" inputMode="decimal" min={0} max={100} value={d.management ?? ""} onChange={(e) => set({ management: e.target.value === "" ? null : Number(e.target.value) })} /></div></label>
      </>}

      {err && <p className="aw-err" role="alert"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3l10 18H2L12 3zM12 10v5M12 18h.01" /></svg>{err}</p>}
    </div></div>

    <footer className="aw-foot">
      <button className="aw-back" onClick={() => (i > 0 ? setAt(i - 1) : close())}>{i > 0 ? "Back" : "Cancel"}</button>
      <button className="aw-next" onClick={next} disabled={!!busy}>{busy ? "Saving…" : last ? "Finish" : i === 0 ? "Let's start" : "Continue"}</button>
    </footer>

    {busy && <div className="aw-busy" role="status" aria-live="polite"><div>{busy.lines.map((l, k) => <p key={l} className={k < busy.done ? "ok" : k === busy.done ? "now" : ""}>{k < busy.done ? <Ok /> : k === busy.done ? <Spinner /> : <i />}{l}</p>)}</div></div>}
  </div>;
}

/* ---------- Pieces ---------- */

function Opener({ n, title, text }: { n: number; title: string; text: string }) {
  return <div className="aw-open"><span className="aw-num">{n}</span><p className="aw-kicker">Part {n} of 3</p><h1>{title}</h1><p className="aw-lead">{text}</p></div>;
}

function Radio({ on, onClick, label, sub }: { on: boolean; onClick: () => void; label: string; sub?: string }) {
  return <button type="button" role="radio" aria-checked={on} className={`aw-opt-row${on ? " on" : ""}`} onClick={onClick}><span className="aw-dot" /><span><b>{label}</b>{sub && <small>{sub}</small>}</span></button>;
}
function Check({ on, onClick, label, sub }: { on: boolean; onClick: () => void; label: string; sub?: string }) {
  return <button type="button" role="checkbox" aria-checked={on} className={`aw-opt-row${on ? " on" : ""}`} onClick={onClick}><span className="aw-box">{on && <Ok />}</span><span><b>{label}</b>{sub && <small>{sub}</small>}</span></button>;
}
function Ticks({ title, lead, items, on, toggle }: { title: string; lead?: string; items: [string, string][]; on: string[]; toggle: (v: string) => void }) {
  return <><h1>{title}</h1>{lead && <p className="aw-lead">{lead}</p>}<div className="aw-ticks">{items.map(([l, v]) => <Check key={v} on={on.includes(v)} onClick={() => toggle(v)} label={l} />)}</div></>;
}

function Counter({ label, sub, value, min, max, on, small }: { label: string; sub?: string; value: number; min: number; max: number; on: (n: number) => void; small?: boolean }) {
  return <div className={`aw-count${small ? " small" : ""}`}>
    <span><b>{label}</b>{sub && <small>{sub}</small>}</span>
    <div><button onClick={() => on(value - 1)} disabled={value <= min} aria-label={`Fewer: ${label}`}>−</button><output aria-live="polite">{value}</output><button onClick={() => on(value + 1)} disabled={value >= max} aria-label={`More: ${label}`}>+</button></div>
  </div>;
}

/** A number of nights the host can clear and retype freely; it's only checked (and kept within limits) when they leave the box. */
function Nights({ label, value, min, max, on }: { label: string; value: number; min: number; max: number; on: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const [note, setNote] = useState("");
  useEffect(() => { setText((t) => (Number(t) === value ? t : String(value))); }, [value]);
  const done = () => {
    const n = Math.round(Number(text));
    const v = !text.trim() || !Number.isFinite(n) ? value : Math.max(min, Math.min(max, n));
    setNote(text.trim() && Number.isFinite(n) && n !== v ? (n > max ? `The most is ${max} nights.` : `It can't be less than ${min} night${min === 1 ? "" : "s"}.`) : "");
    setText(String(v)); if (v !== value) on(v);
  };
  return <label className="aw-field"><span>{label}</span><div className="aw-unit"><input type="text" inputMode="numeric" pattern="[0-9]*" value={text}
    onChange={(e) => { const t = e.target.value.replace(/[^0-9]/g, "").slice(0, 4); setText(t); setNote(""); const n = Number(t); if (t && n >= min && n <= max) on(n); }}
    onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} /><em>nights</em></div>
    {note && <small className="aw-warn">{note}</small>}</label>;
}

function Money({ label, sub, sym, value, on, after }: { label: string; sub?: string; sym: string; value: number | null; on: (v: number | null) => void; after?: string }) {
  return <label className="aw-field"><span>{label}</span>{sub && <small>{sub}</small>}<div className="aw-unit pre"><em>{sym}</em><input type="number" inputMode="decimal" min={0} step="1" value={value ?? ""} onChange={(e) => on(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))} />{after && <em className="after">{after}</em>}</div></label>;
}

function AiText({ title, lead, value, onChange, label }: { title: string; lead: string; value: string; onChange: (v: string) => void; label: string }) {
  return <><h1>{title}</h1><p className="aw-lead">{lead}</p>
    <label className="aw-field"><span>{label}</span><textarea rows={8} value={value} onChange={(e) => onChange(e.target.value)} placeholder="TrustiHost AI couldn't find enough about the area. Write a few lines in your own words, or leave it for later." /></label></>;
}

function Pin({ d, set, onPick }: { d: WizardData; set: (p: Partial<WizardData>) => void; onPick: (f: Found) => void }) {
  if (!d.pin) return <><h1>Let&apos;s find it on the map</h1>
    <p className="aw-lead">We couldn&apos;t match &ldquo;{[d.address.line1, d.address.city, d.address.postcode].filter(Boolean).join(", ")}&rdquo;. Search for the street or a full postcode, or use your location if you&apos;re at the property.</p>
    <AddressFinder onPick={onPick} autoFocus initial={[d.address.line1, d.address.city].filter(Boolean).join(", ")} />
    <p className="aw-hint">You can also carry on without a pin: guests still get the address once they&apos;ve booked.</p></>;
  const { lat, lng } = d.pin;
  return <>
    <h1>Is the pin in the right spot?</h1>
    <p className="aw-lead">{[d.address.line1, d.address.city, d.address.postcode].filter(Boolean).join(", ")}{d.area ? ` · ${d.area}` : ""}</p>
    <PinMap lat={lat} lng={lng} onMove={(pin) => set({ pin })} height={Math.min(420, typeof window !== "undefined" ? Math.round(window.innerHeight * 0.5) : 380)} label="Map of the address" />
    <p className="aw-hint" style={{ marginTop: 12 }}>Drag the map so the pin sits on the front door. Guests only see the exact spot once they&apos;ve booked.</p>
  </>;
}

type Found = { label: string; line1: string; city: string; postcode: string; lat: number; lng: number; area: string };

/** Search box with address suggestions as you type (OpenStreetMap and postcodes.io), plus "use my location". */
function AddressFinder({ onPick, autoFocus, initial = "" }: { onPick: (f: Found) => void; autoFocus?: boolean; initial?: string }) {
  const [q, setQ] = useState(initial);
  const [list, setList] = useState<Found[]>([]);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [done, setDone] = useState("");
  const [open, setOpen] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 3) { setList([]); return; }
    const n = ++seq.current;
    const h = setTimeout(async () => {
      setBusy(true);
      try {
        const r = await api<{ results: Found[] }>("/api/staff/properties/wizard", { body: { action: "search", q: t } });
        if (n === seq.current) { setList(r.results); setOpen(true); }
      } catch { if (n === seq.current) setList([]); } finally { if (n === seq.current) setBusy(false); }
    }, 350);
    return () => clearTimeout(h);
  }, [q]);
  const choose = (f: Found) => { onPick(f); setOpen(false); setDone(f.label); setQ(f.label); setErr(""); };
  const here = () => {
    if (!navigator.geolocation) { setErr("This browser can't share your location. Search for the address instead."); return; }
    setBusy(true); setErr("");
    const ok = async (p: GeolocationPosition) => {
      try {
        const r = await api<{ place: Found }>("/api/staff/properties/wizard", { body: { action: "here", lat: p.coords.latitude, lng: p.coords.longitude } });
        choose(r.place);
      } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    };
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const fail = (e: GeolocationPositionError) => {
      setBusy(false);
      if (e.code === e.PERMISSION_DENIED) setErr(ios
        ? "Location is switched off for this site. On iPad or iPhone: Settings → Privacy & Security → Location Services → turn it on, then Safari Websites → While Using the App. Then tap aA in Safari's address bar → Website Settings → Location → Allow, and try again."
        : "Location is blocked for this site. Tap the padlock or settings icon by the web address, allow Location, then try again.");
      else if (e.code === e.TIMEOUT) setErr("Your device took too long to find where you are. Try again near a window, or search for the address instead.");
      else setErr("Your device couldn't work out where you are (this happens on Wi-Fi-only tablets). Search for the address instead.");
    };
    // A quick, rough fix first (fine on Wi-Fi-only tablets); if that fails, one more go with GPS and longer to wait.
    navigator.geolocation.getCurrentPosition(ok, (e) => {
      if (e.code === e.PERMISSION_DENIED) return fail(e);
      navigator.geolocation.getCurrentPosition(ok, fail, { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  };
  return (
    <div className="aw-find">
      <label className="aw-find-box">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input value={q} autoFocus={autoFocus} onChange={(e) => { setQ(e.target.value); setDone(""); }} onFocus={() => list.length && setOpen(true)}
          placeholder="Search for the address or postcode" aria-label="Search for the address" autoComplete="off" />
        {busy && <span className="aw-find-spin" aria-hidden="true" />}
      </label>
      {open && list.length > 0 && <ul className="aw-find-list" role="listbox">
        {list.map((f, i) => <li key={f.label + i}><button type="button" onClick={() => choose(f)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
          <span>{f.label}</span></button></li>)}
      </ul>}
      {open && !busy && q.trim().length >= 3 && !list.length && !done && <p className="aw-hint">No matches yet. Try just the street and town, like &ldquo;Lovat Lane, London&rdquo;, or a full postcode.</p>}
      <div className="aw-find-row">
        <button type="button" className="aw-link" onClick={here} disabled={busy}>📍 Use my current location</button>
        {done && <span className="aw-find-ok">✓ Address filled in and pinned</span>}
      </div>
      {err && <p className="aw-hint bad">{err}</p>}
    </div>
  );
}

type SpeechRec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void };
function Speech({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [on, setOn] = useState(false);
  const rec = useRef<SpeechRec | null>(null);
  const [can, setCan] = useState(false);
  useEffect(() => { setCan(!!((window as unknown as Record<string, unknown>).SpeechRecognition || (window as unknown as Record<string, unknown>).webkitSpeechRecognition)); }, []);
  const start = () => {
    const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const C = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!C) return;
    const r = new C(); r.lang = "en-GB"; r.interimResults = false; r.continuous = true;
    const before = value;
    r.onresult = (e) => { const said = Array.from(e.results).map((x) => x[0].transcript).join(" "); onChange(`${before}${before && !before.endsWith(" ") ? " " : ""}${said}`.slice(0, 1000)); };
    r.onend = () => setOn(false);
    rec.current = r; r.start(); setOn(true);
  };
  return <div className="aw-speech">
    <textarea rows={6} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={1000} aria-label="What makes it special" />
    {can && <button className={`aw-mic${on ? " on" : ""}`} onClick={() => (on ? rec.current?.stop() : start())} aria-pressed={on}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></svg>{on ? "Listening… tap to stop" : "Say it instead"}</button>}
  </div>;
}

function Ready({ id, d, cover, noun, kind }: { id: string; d: WizardData; cover: string | null; noun: string; kind: Kind }) {
  const sym = SYM[d.currency];
  const facts = [`${d.guests} guest${d.guests === 1 ? "" : "s"}`, `${d.beds} bed${d.beds === 1 ? "" : "s"}`, kind === "room" ? ({ "Private en-suite": "en-suite", "Private, outside the room": "private bathroom", Shared: "shared bathroom" } as Record<string, string>)[d.bathroom_type] ?? null : `${d.bathrooms} bath${d.bathrooms === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  return <div className="aw aw-done" role="dialog" aria-modal="true" aria-labelledby="aw-ready">
    <div className="aw-card">
      <div className="aw-cover">{cover
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={cover} alt="" /> : <span>{d.name.slice(0, 1).toUpperCase()}</span>}</div>
      <h2>{d.name}</h2>
      <p>{facts}</p>
      {d.nightly ? <p className="aw-rate"><b>{sym}{d.nightly}</b> per night</p> : null}
    </div>
    <h1 id="aw-ready">Your {noun} is ready!</h1>
    <p className="aw-lead">It has its own guest page and QR code, and it&apos;s in your calendar. Next, link it to its listing on Airbnb, Booking.com or Vrbo, or take direct bookings.</p>
    <div className="aw-done-btns">
      <Link className="aw-next" href={`/staff/properties/${id}`}>Explore now</Link>
      <Link className="aw-back" href={`/staff/properties/new${kind === "room" ? `?type=room&building=${encodeURIComponent(d.building)}` : ""}`} onClick={() => setTimeout(() => location.reload(), 50)}>Add another {noun}</Link>
    </div>
  </div>;
}

const Ok = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const Spinner = () => <span className="aw-spin" aria-hidden="true" />;
const Plus = () => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const Spark = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 5.7L19.5 9.5l-5.7 1.8L12 17l-1.8-5.7L4.5 9.5l5.7-1.8L12 2zM19 15l.9 2.6 2.6.9-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9L19 15z" /></svg>;
