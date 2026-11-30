"use client";
import { use, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import { api, saveReport, shrinkPhoto } from "@/components/client";
import { CATEGORIES } from "@/lib/categories";
import { LANGUAGES } from "@/lib/languages";

type Prop = { id: string; name: string; slug: string; city: string };
type Photo = { blob: Blob; url: string };

function guessLang() {
  if (typeof navigator === "undefined") return "en";
  const l = (navigator.language || "en").slice(0, 2).toLowerCase();
  return l in LANGUAGES ? l : "en";
}

export default function Report({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const [prop, setProp] = useState<Prop | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [lang, setLang] = useState("en");
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [err, setErr] = useState("");
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try { setName(localStorage.getItem("th_name") || ""); setPhone(localStorage.getItem("th_phone") || ""); } catch {}
    setLang((() => { try { return localStorage.getItem("th_lang") || guessLang(); } catch { return guessLang(); } })());
    api<{ property: Prop }>(`/api/properties/${encodeURIComponent(slug)}`).then((d) => setProp(d.property)).catch((e) => setLoadErr(e.message));
  }, [slug]);

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    setErr("");
    const next = [...photos];
    for (const f of Array.from(files).slice(0, 4 - photos.length)) {
      try { const blob = await shrinkPhoto(f); next.push({ blob, url: URL.createObjectURL(blob) }); }
      catch (e) { setErr((e as Error).message); }
    }
    setPhotos(next);
  }

  async function submit() {
    if (!prop) return;
    setSending(true); setErr("");
    try { localStorage.setItem("th_name", name); localStorage.setItem("th_phone", phone); localStorage.setItem("th_lang", lang); } catch {}
    const form = new FormData();
    form.set("property", prop.slug); form.set("guestName", name); form.set("guestPhone", phone); form.set("lang", lang);
    form.set("category", category); form.set("title", title); form.set("description", desc);
    photos.forEach((p, i) => form.append("photos", p.blob, `photo-${i + 1}.jpg`));
    try {
      const r = await api<{ id: string; token: string }>("/api/issues", { form });
      saveReport({ id: r.id, token: r.token, title, property: prop.name, at: Date.now() });
      router.push(`/i/${r.id}#t=${r.token}`);
    } catch (e) { setErr((e as Error).message); setSending(false); }
  }

  if (loadErr) return (<><Header /><main className="wrap"><div className="col"><p className="callout">{loadErr}</p><a className="btn" href="/">Choose your property</a></div></main></>);
  if (!prop) return (<><Header /><main className="wrap"><div className="col"><p className="muted">Loading…</p></div></main></>);

  const okStep1 = name.trim().length > 0;
  const okStep2 = !!category && title.trim().length > 0;
  const okStep4 = desc.trim().length >= 10;

  return (
    <>
      <Header />
      <main className="wrap">
        <div className="col">
          <div className="row"><span className="label">New report · step {step} of 4</span><span className="muted small" style={{ marginLeft: "auto" }}>{prop.name}</span></div>
          <div className="steps" aria-hidden="true">{[1, 2, 3, 4].map((n) => <span key={n} className={n <= step ? "on" : ""} />)}</div>
          <section className="panel">
            {step === 1 && (<>
              <h2>Welcome to {prop.name}</h2>
              <div className="field"><label htmlFor="name">Your name</label>
                <input id="name" type="text" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya Shah" /></div>
              <div className="field"><label htmlFor="phone">Mobile number <span className="muted">(optional)</span></label>
                <input id="phone" type="tel" autoComplete="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="So a technician can reach you" /></div>
              <div className="field"><label htmlFor="lang">Language for the chat</label>
                <select id="lang" value={lang} onChange={(e) => setLang(e.target.value)}>
                  {Object.entries(LANGUAGES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
                <span className="muted small">Write in any language. The assistant and the team&apos;s replies are translated for you.</span></div>
            </>)}
            {step === 2 && (<>
              <h2>What&apos;s the problem?</h2>
              <div className="field"><span className="flabel">Type of issue</span>
                <div className="chips">{CATEGORIES.map((c) => <button key={c} type="button" className="chip" aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>)}</div></div>
              <div className="field"><label htmlFor="title">In a few words</label>
                <input id="title" type="text" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Shower is only running cold" /></div>
            </>)}
            {step === 3 && (<>
              <h2>Take photos of the problem</h2>
              <p className="muted">Up to 4 photos. One up close and one from further back helps us see where it is. Skip this if a photo won&apos;t help.</p>
              <div className="photos">
                {photos.map((p, i) => (
                  <div className="ph" key={p.url}><img src={p.url} alt={`Photo ${i + 1}`} />
                    <button className="x" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((x) => x !== p))}>×</button></div>
                ))}
                {photos.length < 4 && <label className="addph" htmlFor="photo">+ Take or add photo</label>}
              </div>
              <input ref={fileRef} id="photo" type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
            </>)}
            {step === 4 && (<>
              <h2>Describe what&apos;s happening</h2>
              <div className="field"><label htmlFor="desc">Details</label>
                <textarea id="desc" maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="When did it start? What have you tried? Any noises, smells or leaks?" /></div>
              <p className="callout bad">Smell gas, see smoke or sparks? Leave the property and call emergency services first, then report it here.</p>
            </>)}
            {err && <p className="callout">{err}</p>}
            <div className="row" style={{ justifyContent: "space-between" }}>
              {step === 1 ? <a className="btn" href="/">Cancel</a> : <button className="btn" onClick={() => setStep(step - 1)}>Back</button>}
              {step === 1 && <button className="btn primary" disabled={!okStep1} onClick={() => setStep(2)}>Next</button>}
              {step === 2 && <button className="btn primary" disabled={!okStep2} onClick={() => setStep(3)}>Next: photos</button>}
              {step === 3 && <button className="btn primary" onClick={() => setStep(4)}>{photos.length ? "Next: describe it" : "Skip photos"}</button>}
              {step === 4 && <button className="btn primary" disabled={!okStep4 || sending} onClick={submit}>{sending ? <><span className="spin" /> Sending…</> : "Get help now"}</button>}
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
