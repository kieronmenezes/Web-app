"use client";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { upload, uploadPresigned } from "@vercel/blob/client";
import Header from "@/components/Header";
import { api, saveReport, shrinkPhoto, videoInfo } from "@/components/client";
import { AREAS, areaByKey, categoryFor, type Area, type Problem } from "@/lib/guest-issues";
import { LANGUAGES } from "@/lib/languages";

type Prop = { id: string; name: string; slug: string; city: string };
type Screen = "pick" | "problem" | "fix" | "safety" | "fixed" | "media" | "send";
const STAGE: Record<Screen, number> = { pick: 1, problem: 1, fix: 2, safety: 2, fixed: 2, media: 3, send: 4 };
const STAGES = ["Problem", "Quick fix", "Photos", "Send"];
const tel = (n: string) => `tel:${n.replace(/[^+0-9]/g, "")}`;

function Icon({ d, size = 30 }: { d: string; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

/** Every problem across all areas, for the "type a word" search on the first screen. */
const ALL_PROBLEMS = AREAS.flatMap((a) => a.problems.filter((p) => p.key !== "other").map((p) => ({ a, p, hay: `${a.label} ${p.label}`.toLowerCase() })));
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
  const [videos, setVideos] = useState<{ access: "public" | "private"; mode?: "token" | "presigned" } | null>(null);
  const [contact, setContact] = useState<{ phone: string | null; emergency: string | null }>({ phone: null, emergency: null });
  const [loadErr, setLoadErr] = useState("");
  const [screen, setScreen] = useState<Screen>("pick");
  const [area, setArea] = useState<Area | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [triedTips, setTriedTips] = useState(false);
  const [find, setFind] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [lang, setLang] = useState("en");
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
    api<{ property: Prop; videos: { access: "public" | "private"; mode?: "token" | "presigned" } | null; contact: { phone: string | null; emergency: string | null } }>(`/api/properties/${encodeURIComponent(slug)}`)
      .then((d) => {
        setProp(d.property); setVideos(d.videos); if (d.contact) setContact(d.contact);
        try { localStorage.setItem("th_last_prop", JSON.stringify({ slug: d.property.slug, name: d.property.name, city: d.property.city })); } catch {}
      }).catch((e) => setLoadErr(e.message));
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
      const opts = {
        access: videos!.access,
        handleUploadUrl: "/api/uploads/video",
        clientPayload: JSON.stringify({ issueId: issue.id, token: issue.token }),
        onUploadProgress: ({ percentage }: { percentage: number }) => setSending(`${label}… ${Math.round(percentage)}%`),
      };
      const path = `issues/${issue.id}/video-${i + 1}.${ext}`;
      const blob = videos!.mode === "presigned"
        ? await uploadPresigned(path, v.file, opts)
        : await upload(path, v.file, { ...opts, multipart: v.file.size > 20 * 1024 * 1024 });
      await api(`/api/issues/${issue.id}/videos`, {
        token: issue.token,
        body: { url: blob.url, pathname: blob.pathname, posterPhotoId: v.poster ? issue.frameIds[frameIndex(i)] ?? null : null },
      });
      setUploaded(i + 1);
    }
  }

  const category = area ? categoryFor(area, problem ?? undefined) : "Other";
  const description = [
    desc.trim(),
    area && problem && problem.key !== "other" ? `${area.label}: ${problem.label}.` : area && area.key !== "other" ? `Area: ${area.label}.` : "",
    triedTips ? "The guest has already tried the suggested quick fixes." : "",
  ].filter(Boolean).join("\n\n") || title.trim();

  function chooseArea(a: Area) {
    setArea(a); setProblem(null); setTriedTips(false); setFind("");
    if (!a.problems.length) { setTitle(""); setScreen("send"); } else setScreen("problem");
    window.scrollTo(0, 0);
  }
  function chooseProblem(a: Area, p: Problem) {
    setArea(a); setProblem(p); setTriedTips(false); setFind("");
    setTitle(p.key === "other" ? "" : p.label);
    setScreen(p.level === "emergency" ? "safety" : p.tips?.length ? "fix" : "media");
    window.scrollTo(0, 0);
  }
  function back() {
    const to: Record<Screen, Screen> = { pick: "pick", problem: "pick", fix: "problem", safety: "problem", fixed: "fix", media: problem?.level === "emergency" ? "safety" : problem?.tips?.length ? "fix" : area?.problems.length ? "problem" : "pick", send: area?.problems.length ? "media" : "pick" };
    setScreen(to[screen]); window.scrollTo(0, 0);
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
        form.set("category", category); form.set("title", title.trim()); form.set("description", description);
        media.forEach((m, i) => {
          if (m.kind === "photo") form.append("photos", m.blob, `photo-${i + 1}.jpg`);
          else if (m.poster) form.append("frames", m.poster, `frame-${i + 1}.jpg`);
        });
        const r = await api<{ id: string; ref: number; token: string; frameIds: string[] }>("/api/issues", { form });
        saveReport({ id: r.id, token: r.token, title, property: prop.name, ref: r.ref, at: Date.now() });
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

  const person = contact.emergency || contact.phone;
  const okSend = name.trim().length > 0 && title.trim().length > 0;
  const canAddMore = photoCount < MAX_PHOTOS || (!!videos && videoCount < MAX_VIDEOS);
  const stage = STAGE[screen];
  const hits = find.trim().length >= 2 ? ALL_PROBLEMS.filter((x) => find.toLowerCase().split(/\s+/).filter(Boolean).every((w) => x.hay.includes(w))).slice(0, 8) : [];

  return (
    <>
      <Header />
      <main className="wrap">
        <div className="col gi ios">
          <div className="row"><span className="label">{prop.name}</span>
            {screen !== "pick" && <button className="btn small gi-back" disabled={!!sending} onClick={back}>‹ Back</button>}</div>
          <ol className="gi-stages" aria-label="Progress">{STAGES.map((l, i) => <li key={l} className={i + 1 < stage ? "done" : i + 1 === stage ? "on" : ""} aria-current={i + 1 === stage ? "step" : undefined}>{l}</li>)}</ol>

          {screen === "pick" && (<section className="panel">
            <h2>How can we help?</h2>
            <p className="muted">Tap what&apos;s not working. We&apos;ll suggest quick fixes, and send someone if it needs it.</p>
            <div className="gi-find">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
              <input type="search" aria-label="Search problems" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Or type a word, e.g. shower, wifi, key" />
            </div>
            {find.trim().length >= 2 ? (
              <div className="gi-list">
                {hits.map(({ a, p }) => (
                  <button key={a.key + p.key} className="gi-row" onClick={() => chooseProblem(a, p)}>
                    <span className="ios-icon sm" style={{ background: a.tint }}><Icon d={a.icon} size={18} /></span>
                    <span className="grow"><b>{p.label}</b><span className="muted small">{a.label}</span></span>
                    {p.level && <span className={`gi-tag ${p.level}`}>{p.level === "emergency" ? "Emergency" : "Urgent"}</span>}
                    <span className="find-go" aria-hidden="true">›</span>
                  </button>
                ))}
                <button className="gi-row" onClick={() => { setArea(areaByKey("other")!); setProblem(null); setTitle(find.trim().slice(0, 100)); setScreen("send"); }}>
                  <span className="ios-icon sm" style={{ background: areaByKey("other")!.tint }}><Icon d={areaByKey("other")!.icon} size={18} /></span>
                  <span className="grow"><b>{hits.length ? "None of these" : `Report "${find.trim()}"`}</b><span className="muted small">Tell us in your own words</span></span>
                  <span className="find-go" aria-hidden="true">›</span>
                </button>
              </div>
            ) : (
              <div className="gi-tiles">
                {AREAS.map((a) => (
                  <button key={a.key} className="gi-tile" onClick={() => chooseArea(a)}>
                    <span className="ios-icon" style={{ background: a.tint }}><Icon d={a.icon} size={26} /></span><span>{a.label}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="gi-person">
              {person ? <a className="btn" href={tel(person)}><Icon d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" size={18} /> Speak to a person</a>
                : <button className="btn" onClick={() => chooseArea(areaByKey("other")!)}>Message the team</button>}
              <span className="muted small">Gas, smoke or fire? Leave and call <a href="tel:999">999</a>.</span>
            </div>
          </section>)}

          {screen === "problem" && area && (<section className="panel">
            <div className="gi-head"><span className="ios-icon lg" style={{ background: area.tint }}><Icon d={area.icon} size={30} /></span><div><span className="muted small">{area.label}</span><h2>What&apos;s happening?</h2></div></div>
            <div className="gi-list">
              {area.problems.map((p) => (
                <button key={p.key} className={`gi-row${p.key === "other" ? " other" : ""}`} onClick={() => chooseProblem(area, p)}>
                  <span className="grow"><b>{p.label}</b>{p.tips?.length ? <span className="muted small">Quick fix available</span> : null}</span>
                  {p.level && <span className={`gi-tag ${p.level}`}>{p.level === "emergency" ? "Emergency" : "Urgent"}</span>}
                  <span className="find-go" aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          </section>)}

          {screen === "fix" && area && problem && (<section className="panel">
            <span className="muted small">{area.label} · {problem.label}</span>
            <h2>Try this first</h2>
            <p className="muted">Most guests sort this in a couple of minutes. If it doesn&apos;t help, we&apos;ll take it from here.</p>
            <ol className="gi-tips">{problem.tips!.map((t, i) => <li key={i}><span className="gi-num">{i + 1}</span><span>{t}</span></li>)}</ol>
            <div className="gi-choice">
              <button className="btn" onClick={() => { setScreen("fixed"); window.scrollTo(0, 0); }}>That fixed it</button>
              <button className="btn primary" onClick={() => { setTriedTips(true); setScreen("media"); window.scrollTo(0, 0); }}>Still not working</button>
            </div>
            {problem.level === "urgent" && <button className="linkish small" onClick={() => { setScreen("media"); window.scrollTo(0, 0); }}>Skip and report it now</button>}
          </section>)}

          {screen === "fixed" && (<section className="panel gi-done">
            <span className="gi-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
            <h2>Great, glad that&apos;s sorted!</h2>
            <p className="muted">Nothing has been sent. If it happens again, come back here any time.</p>
            <div className="gi-choice">
              <button className="btn" onClick={() => { setScreen("pick"); setArea(null); setProblem(null); }}>Something else</button>
              <button className="btn" onClick={() => { setTriedTips(true); setScreen("media"); }}>Let the host know anyway</button>
            </div>
          </section>)}

          {screen === "safety" && problem && (<section className="panel gi-sos">
            <span className="gi-tag emergency">Emergency</span>
            <h2>{problem.label}: do this now</h2>
            <ol className="gi-tips">{(problem.safety ?? []).map((t, i) => <li key={i}><span className="gi-num">{i + 1}</span><span>{t}</span></li>)}</ol>
            <div className="gi-calls">
              <a className="btn danger" href="tel:999">Call 999</a>
              {/gas|carbon/i.test(problem.label) && <a className="btn danger" href="tel:0800111999">Gas emergency 0800 111 999</a>}
              {person && <a className="btn" href={tel(person)}>Call the host now</a>}
            </div>
            <button className="btn primary" onClick={() => { setScreen("media"); window.scrollTo(0, 0); }}>I&apos;m safe. Report it to the team</button>
          </section>)}

          {screen === "media" && (<section className="panel">
            <h2>{videos ? "Show us the problem" : "Take a photo"}</h2>
            <p className="muted">
              {videos
                ? <>Up to {MAX_PHOTOS} photos and {MAX_VIDEOS} short videos. A video helps with noises, leaks or anything that flickers. Skip this if it won&apos;t help.</>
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
            {err && <p className="callout">{err}</p>}
            <div className="row gi-media-next" style={{ justifyContent: "flex-end" }}>
              <button className="btn primary" style={{ flex: 1, padding: 15 }} onClick={() => { setErr(""); setScreen("send"); window.scrollTo(0, 0); }}>{media.length ? "Next" : "Skip this"}</button>
            </div>
          </section>)}

          {screen === "send" && (<section className="panel">
            <h2>Nearly done</h2>
            {area && problem && problem.key !== "other" ? (
              <div className="gi-summary"><span className="ios-icon sm" style={{ background: area.tint }}><Icon d={area.icon} size={18} /></span><span className="grow"><b>{problem.label}</b><span className="muted small">{area.label}{media.length ? ` · ${media.length} attached` : ""}</span></span>
                {problem.level && <span className={`gi-tag ${problem.level}`}>{problem.level === "emergency" ? "Emergency" : "Urgent"}</span>}</div>
            ) : (
              <div className="field"><label htmlFor="title">What&apos;s wrong, in a few words</label>
                <input id="title" type="text" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={area && area.key !== "other" ? `e.g. something with the ${area.label.toLowerCase()}` : "e.g. Balcony door is sticking"} /></div>
            )}
            <div className="field"><label htmlFor="desc">Anything else we should know? <span className="muted">(optional)</span></label>
              <textarea id="desc" maxLength={1800} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="When did it start? Where exactly? Any noises, smells or leaks?" /></div>
            <div className="field"><label htmlFor="name">Your name</label>
              <input id="name" type="text" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya Shah" /></div>
            <div className="field"><label htmlFor="phone">Mobile number for text updates <span className="muted">(recommended)</span></label>
              <input id="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="e.g. 07700 900123" />
              <span className="muted small">We&apos;ll text you a private link to your report. You can then close this page: replies come by text, and you can text back.</span></div>
            <div className="field"><label htmlFor="lang">Language for the chat</label>
              <select id="lang" value={lang} onChange={(e) => setLang(e.target.value)}>
                {Object.entries(LANGUAGES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
              <span className="muted small">Write in any language. The assistant and the team&apos;s replies are translated for you.</span></div>
            {err && <p className="callout">{err}</p>}
            {err && created && <button className="btn" onClick={() => router.push(`/i/${created.id}#t=${created.token}`)}>Continue without the video</button>}
            <button className="btn primary gi-send" disabled={!okSend || !!sending} onClick={submit}>{sending ? <><span className="spin" /> {sending}</> : created ? "Try the video again" : "Send to the team"}</button>
            {!okSend && !sending && <p className="muted small" style={{ textAlign: "center" }}>{!title.trim() ? "Tell us what's wrong, then add your name." : "Add your name to send."}</p>}
          </section>)}

          {contact.phone && screen !== "pick" && <p className="muted small" style={{ textAlign: "center" }}>Questions about your stay? Call your host on <a href={tel(contact.phone)}>{contact.phone}</a>.</p>}
        </div>
      </main>
    </>
  );
}
