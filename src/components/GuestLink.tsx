"use client";
import { useEffect, useState } from "react";
import { api } from "@/components/client";

let cached: Promise<string> | null = null;
/** The start of this host's guest links, e.g. https://harbourstays.trustihost.com (same as the QR codes). */
export function useGuestOrigin(): string {
  const [o, setO] = useState("");
  useEffect(() => {
    cached ??= api<{ origin: string }>("/api/staff/guest-links").then((d) => d.origin).catch(() => { cached = null; return window.location.origin; });
    cached.then(setO);
  }, []);
  return o;
}
export const reportLink = (origin: string, slug: string) => `${origin}/p/${slug}`;
export const buildingLink = (origin: string, slug: string) => `${origin}/b/${slug}`;

export async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    // Older browsers / no permission: fall back to a hidden text box.
    try { const el = document.createElement("textarea"); el.value = t; el.style.position = "fixed"; el.style.opacity = "0"; document.body.appendChild(el); el.select(); const ok = document.execCommand("copy"); el.remove(); return ok; }
    catch { return false; }
  }
}

/** A "Copy link" button that says Copied ✓ for a moment. */
export function CopyLink({ url, className = "btn small", label = "Copy link", title }: { url: string; className?: string; label?: string; title?: string }) {
  const [done, setDone] = useState<"" | "ok" | "fail">("");
  return <button type="button" className={className} disabled={!url} title={title ?? url}
    onClick={async () => { setDone((await copyText(url)) ? "ok" : "fail"); setTimeout(() => setDone(""), 1800); }}>
    {done === "ok" ? "Copied ✓" : done === "fail" ? "Couldn't copy" : label}
  </button>;
}

/** The link in a box (tap to select), with Copy and, on phones, Share. */
export function LinkBox({ url, name }: { url: string; name: string }) {
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== "undefined" && !!navigator.share), []);
  return (
    <div className="gl-box">
      <input readOnly value={url || "Loading…"} aria-label={`Guest report link for ${name}`} onFocus={(e) => e.target.select()} />
      <CopyLink url={url} className="pd-btn primary" />
      {canShare && <button type="button" className="pd-btn" disabled={!url} onClick={() => navigator.share({ title: `Report a problem at ${name}`, url }).catch(() => {})}>Share</button>}
    </div>
  );
}
