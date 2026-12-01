"use client";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import Header from "@/components/Header";
import { api, saveReport, shrinkPhoto, videoInfo } from "@/components/client";
import { CATEGORIES } from "@/lib/categories";
import { LANGUAGES } from "@/lib/languages";

type Prop = { id: string; name: string; slug: string; city: string };
type Media =
  | { kind: "photo"; blob: Blob; url: string }
  | { kind: "video"; file: File; poster: Blob | null; url: string; seconds: number };

const MAX_PHOTOS = 4, MAX_VIDEOS = 2, MAX_VIDEO_MB = 200, MAX_VIDEO_SECONDS = 180;

function guessLang() {
  if (typeof navigator === "undefined") return "en";
  const l = (navigator.language || "en").slice(0, 2).toLowerCase();
  return l in LANGUAGES ? l : "en";
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export default function Report({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const [prop, setProp] = useState<Prop | null>(null);
  const [videos, setVideos] = useState<{ access: "public" | "private" } | null>(null);
  const [contact, setContact] = useState<{ phone: string | null; emergency: string | null }>({ phone: null, emergency: null });
  const [loadErr, setLoadErr] = useState("");
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [lang, setLang] = useState("en");
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [media, setMedia] = useState<Media[]>([]);
  const [err, setErr] = useState("");
  const [sending, setSending] = useState("");
  const [created, setCreated] = useState<{ id: string; token: string; frameIds: string[] } | null>(null);
  const [uploaded, setUploaded] = useState(0); // videos already attached, so a retry skips them

  useEffect(() => {
    try { setName(localStorage.getItem("th_name") || ""); setPhone(localStorage.getItem("th_phone") || ""); } catch {}
    setLang((() => { try { return localStorage.getItem("th_lang") || guessLang(); } catch { return guessLang(); } })());
    api<{ property: Prop; videos: { access: "public" | "private" } | null; contact: { phone: string | null; emergency: string | null } }>(`/api/properties/${encodeURIComponent(slug)}`)
      .then((d) => { setProp(d.property); setVideos(d.videos); if (d.contact) setContact(d.contact); }).catch((e) => setLoadErr(e.message));
  }, [slug]);

  const photoCount = media.filter((m) => m.kind === "photo").length;
  const videoCount = media.filter((m) => m.kind === "video").length;

  async function addMedia(files: FileList | null) {
    if (!files) return;
    setErr("");
    const next = [...media];
    for (const f of Array.from(files)) {
      if (f.type.startsWith("video/")) {
        if (!videos) { setErr("Videos can't be sent yet. Please add photos instead."); continue; }
        if (next.filter((m) => m.kind === "video").length >= MAX_VIDEOS) { setErr(`You can add up to ${MAX_VIDEOS} videos.`); continue; }
        if (f.size > MAX_VIDEO_MB * 1024 * 1024) { setErr(`That video is too large. Keep videos under ${MAX_VIDEO_MB} MB (about 1–2 minutes).`); continue; }
        try {
          const info = await videoInfo(f);
          if (info.seconds > MAX_VIDEO_SECONDS) { setErr(`Keep videos under ${MAX_VIDEO_SECONDS / 60} minutes. Trim it and try again.`); continue; }
          next.push({ kind: "video", file: f, poster: info.poster, url: info.poster ? URL.createObjectURL(info.poster) : "", seconds: info.seconds });
        } catch (e) { setErr((e as Error).message); }
      } else {
        if (next.filter((m) => m.kind === "photo").length >= MAX_PHOTOS) { setErr(`You can add up to ${MAX_PHOTOS} photos.`); continue; }
        try { const blob = await shrinkPhoto(f); next.push({ kind: "photo", blob, url: URL.createObjectURL(blob) }); }
        catch (e) { setErr((e as Error).message); }
      }
    }
    setMedia(next);
  }

  async function uploadVideos(issue: { id: string; token: string; frameIds: string[] }) {
    const vids = media.filter((m): m is Extract<Media, { kind: "video" }> => m.kind === "video");
    const frameIndex = (i: number) => vids.slice(0, i).filter((v) => v.poster).length;
    for (let i = uploaded; i < vids.length; i++) {
      const v = vids[i];
      const ext = (v.file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4";
      const label = vids.length > 1 ? `Uploading video ${i + 1} of ${vids.length}` : "Uploading video";
      setSending(`${label}…`);
      const blob = await upload(`issues/${issue.id}/video-${i + 1}.${ext}`, v.file, {
        access: videos!.access,
        handleUploadUrl: "/api/uploads/video",
        clientPayload: JSON.stringify({ issueId: issue.id, token: issue.token }),
        multipart: v.file.size > 20 * 1024 * 1024,
        onUploadProgress: ({ percentage }) => setSending(`${label}… ${Math.round(percentage)}%`),
      });
      await api(`/api/issues/${issue.id}/videos`, {
        token: issue.token,
        body: { url: blob.url, pathname: blob.pathname, posterPhotoId: v.poster ? issue.frameIds[frameIndex(i)] ?? null : null },
      });
      setUploaded(i + 1);
    }
  }

  async function submit() {
    if (!prop) return;
    setErr("");
    try { localStorage.setItem("th_name", name); localStorage.setItem("th_phone", phone); localStorage.setItem("th_lang", lang); } catch {}
    let issue = created;
    try {
      if (!issue) {
        setSending("Sending your report…");
        const form = new FormData();
        form.set("property", prop.slug); form.set("guestName", name); form.set("guestPhone", phone); form.set("lang", lang);
        form.set("category", category); form.set("title", title); form.set("description", desc);
        media.forEach((m, i) => {
          if (m.kind === "photo") form.append("photos", m.blob, `photo-${i + 1}.jpg`);
          else if (m.poster) form.append("frames", m.poster, `frame-${i + 1}.jpg`);
        });
        const r = await api<{ id: string; token: string; frameIds: string[] }>("/api/issues", { form });
        saveReport({ id: r.id, token: r.token, title, property: prop.name, at: Date.now() });
        issue = { id: r.id, token: r.token, frameIds: r.frameIds }; setCreated(issue);
      }
      if (videoCount) await uploadVideos(issue);
      router.push(`/i/${issue.id}#t=${issue.token}`);
    } catch (e) {
      setSending("");
      setErr(issue
        ? `Your report was sent, but a video didn't upload: ${(e as Error).message}`
        : (e as Error).message);
    }
  }

  if (loadErr) return (<><Header /><main className="wrap"><div className="col"><p className="callout">{loadErr}</p><a className="btn" href="/report">Choose your property</a></div></main></>);
  if (!prop) return (<><Header /><main className="wrap"><div className="col"><p className="muted">Loading…</p></div></main></>);

  const okStep1 = name.trim().length > 0;
  const okStep2 = !!category && title.trim().length > 0;
  const okStep4 = desc.trim().length >= 10;
  const canAddMore = photoCount < MAX_PHOTOS || (!!videos && videoCount < MAX_VIDEOS);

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
              <h2>{videos ? "Show us the problem" : "Take photos of the problem"}</h2>
              <p className="muted">
                {videos
                  ? <>Add up to {MAX_PHOTOS} photos and {MAX_VIDEOS} short videos. A video helps with noises, leaks or anything that flickers or moves. Skip this if it won&apos;t help.</>
                  : <>Up to {MAX_PHOTOS} photos. One up close and one from further back helps us see where it is. Skip this if a photo won&apos;t help.</>}
              </p>
              <div className="photos">
                {media.map((m, i) => (
                  <div className="ph" key={m.url || i}>
                    {m.url ? <img src={m.url} alt={m.kind === "video" ? `Video ${i + 1}` : `Photo ${i + 1}`} /> : <span className="muted small" style={{ display: "grid", placeItems: "center", height: "100%" }}>Video</span>}
                    {m.kind === "video" && <span className="tag">▶ {mmss(m.seconds)}</span>}
                    <button className="x" aria-label={`Remove ${m.kind} ${i + 1}`} onClick={() => setMedia(media.filter((x) => x !== m))}>×</button>
                  </div>
                ))}
                {canAddMore && <label className="addph" htmlFor="media">{videos ? "+ Take or add photo / video" : "+ Take or add photo"}</label>}
              </div>
              <input id="media" type="file" accept={videos ? "image/*,video/*" : "image/*"} multiple hidden onChange={(e) => { addMedia(e.target.files); e.target.value = ""; }} />
            </>)}
            {step === 4 && (<>
              <h2>Describe what&apos;s happening</h2>
              <div className="field"><label htmlFor="desc">Details</label>
                <textarea id="desc" maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="When did it start? What have you tried? Any noises, smells or leaks?" /></div>
              <p className="callout bad">Smell gas, see smoke or sparks? Leave the property and call 999 first, then report it here.{contact.emergency && <> For anything urgent that can&apos;t wait, call <a href={`tel:${contact.emergency.replace(/[^+0-9]/g, "")}`}>{contact.emergency}</a>.</>}</p>
            </>)}
            {err && <p className="callout">{err}</p>}
            {err && created && <button className="btn" onClick={() => router.push(`/i/${created.id}#t=${created.token}`)}>Continue without the video</button>}
            <div className="row" style={{ justifyContent: "space-between" }}>
              {step === 1 ? <a className="btn" href="/report">Cancel</a> : <button className="btn" disabled={!!sending} onClick={() => setStep(step - 1)}>Back</button>}
              {step === 1 && <button className="btn primary" disabled={!okStep1} onClick={() => setStep(2)}>Next</button>}
              {step === 2 && <button className="btn primary" disabled={!okStep2} onClick={() => setStep(3)}>{videos ? "Next: photos & videos" : "Next: photos"}</button>}
              {step === 3 && <button className="btn primary" onClick={() => setStep(4)}>{media.length ? "Next: describe it" : "Skip this"}</button>}
              {step === 4 && <button className="btn primary" disabled={!okStep4 || !!sending} onClick={submit}>{sending ? <><span className="spin" /> {sending}</> : created ? "Try the video again" : "Get help now"}</button>}
            </div>
          </section>
          {contact.phone && <p className="muted small" style={{ textAlign: "center" }}>Questions about your stay? Call your host on <a href={`tel:${contact.phone.replace(/[^+0-9]/g, "")}`}>{contact.phone}</a>.</p>}
        </div>
      </main>
    </>
  );
}
