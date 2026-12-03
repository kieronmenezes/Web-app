"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** A progress ring (Apple Fitness style). */
export function Ring({ p, done, size = 52 }: { p: number; done?: boolean; size?: number }) {
  const r = 22, c = 2 * Math.PI * r;
  return (
    <span className={`cl-ring${done ? " done" : ""}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r={r} className="bg" /><circle cx="26" cy="26" r={r} className="fg" strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)} /></svg>
      <b>{done ? "✓" : `${p}%`}</b>
    </span>
  );
}

/** Draws a video frame or image to a JPEG no bigger than `max` pixels on its long side. */
function toJpeg(src: HTMLVideoElement | HTMLImageElement, w: number, h: number, max = 1400): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("That photo couldn't be processed."))), "image/jpeg", 0.85));
}

/**
 * Ghost Frame: a full-screen camera with the host's picture-perfect photo of the room laid over it, see-through,
 * so the cleaner lines up the same angle and the room can be compared like-for-like.
 * Falls back to the phone's normal camera picker if live camera access isn't available.
 */
export function GhostCamera({ room, refUrl, onShot, onClose }: { room: string; refUrl: string; onShot: (b: Blob) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState<"starting" | "on" | "off">("starting");
  const [ghost, setGhost] = useState(45);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null, stop = false;
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (video.current) { video.current.srcObject = stream; await video.current.play().catch(() => {}); }
        setLive("on");
      } catch { setLive("off"); }
    })();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); document.body.style.overflow = prev; document.removeEventListener("keydown", key); };
  }, [onClose]);

  async function snap() {
    const v = video.current; if (!v || !v.videoWidth) return;
    setBusy(true);
    try { onShot(await toJpeg(v, v.videoWidth, v.videoHeight)); } finally { setBusy(false); }
  }
  async function picked(f: File) {
    setBusy(true);
    try {
      const url = URL.createObjectURL(f);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("That file isn't a photo we can read.")); img.src = url; });
      onShot(await toJpeg(img, img.naturalWidth, img.naturalHeight)); URL.revokeObjectURL(url);
    } finally { setBusy(false); }
  }

  // Rendered on <body> so it covers the whole screen, above the header and the portal bar.
  return createPortal(
    <div className="ios"><div className="gf" role="dialog" aria-modal="true" aria-label={`Ghost Frame camera for ${room}`}>
      <div className="gf-top">
        <button className="gf-x" onClick={onClose} aria-label="Close camera">✕</button>
        <div><b>{room}</b><span>Line up the room with the ghost, then snap</span></div>
      </div>
      <div className="gf-view">
        {live !== "off" && <video ref={video} playsInline muted autoPlay />}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={refUrl} alt="" className={`gf-ghost${live === "off" ? " still" : ""}`} style={{ opacity: live === "off" ? 1 : ghost / 100 }} />
        {live === "on" && <div className="gf-grid" aria-hidden="true" />}
        {live === "starting" && <p className="gf-msg">Starting camera…</p>}
      </div>
      <div className="gf-bottom">
        {live === "on" ? (<>
          <label className="gf-slider"><span>Ghost</span><input type="range" min={0} max={90} value={ghost} onChange={(e) => setGhost(Number(e.target.value))} aria-label="How see-through the ghost photo is" /></label>
          <button className="gf-shutter" onClick={snap} disabled={busy} aria-label="Take photo"><i /></button>
          <span className="gf-hint">Match the angle</span>
        </>) : live === "off" ? (<>
          <p className="gf-fallback">This is how the room should look. Stand in the same spot and take your photo.</p>
          <label className="ios-btn gf-take" htmlFor="gf-file">{busy ? "Processing…" : "Open camera"}</label>
          <input id="gf-file" type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) picked(f); }} />
        </>) : null}
      </div>
    </div></div>,
    document.body,
  );
}

/** Random, easy-to-read password for a new login (no 0/O or 1/l mix-ups). */
export function makePassword() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const n = new Uint32Array(16); crypto.getRandomValues(n);
  const s = Array.from(n, (x) => chars[x % chars.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}
