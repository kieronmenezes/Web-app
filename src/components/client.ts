"use client";

/** Small fetch helper: JSON in/out, throws Error with the server's message. */
export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown; form?: FormData; token?: string | null } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.token) headers["x-guest-token"] = opts.token;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(opts.body); }
  const res = await fetch(url, { method: opts.method ?? (body ? "POST" : "GET"), headers, body, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data.error || `Request failed (${res.status}). Check your connection and try again.`;
    if (!(res.status === 503 && url === "/api/staff/me") && res.status !== 403 && res.status !== 402) reportError(message, res.status, url); // retried by the page first
    throw Object.assign(new Error(message), { status: res.status });
  }
  return data as T;
}

/** Shrinks a photo to a JPEG no wider than `max` px so uploads stay small. */
export function shrinkPhoto(file: File, max = 1400, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("That photo couldn't be processed."))), "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file isn't a photo we can read. Try a JPEG or PNG.")); };
    img.src = url;
  });
}

export type VideoItem = { id: string; kind: string; url: string; poster: string | null; type: string };

export function ago(t: string | Date | null | undefined) {
  if (!t) return "";
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
export function waited(t: string | Date | null | undefined) {
  if (!t) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
export const ticket = (ref: number) => `MX-${String(ref).padStart(4, "0")}`;

export const STATUS_LABEL: Record<string, string> = {
  troubleshooting: "Troubleshooting with AI",
  escalated: "Waiting for a technician",
  assigned: "Technician assigned",
  on_the_way: "Technician on the way",
  fixed: "Fixed",
  resolved: "Fixed with AI help",
};

/* Guests' reports are remembered on their device so they can come back to them. */
export type SavedReport = { id: string; token: string; title: string; property: string; at: number; ref?: number };
export function savedReports(): SavedReport[] {
  // Only this device's reports from the last 14 days, so the next guest on a shared phone or tablet doesn't see them.
  try { return (JSON.parse(localStorage.getItem("th_reports") || "[]") as SavedReport[]).filter((r) => Date.now() - r.at < 14 * 864e5); } catch { return []; }
}
export function forgetReports() {
  try { localStorage.removeItem("th_reports"); localStorage.removeItem("th_last_prop"); } catch {}
}
export function saveReport(r: SavedReport) {
  try { localStorage.setItem("th_reports", JSON.stringify([r, ...savedReports().filter((x) => x.id !== r.id)].slice(0, 20))); } catch {}
}

/** Repeats `fn` every `ms` while the tab is visible. */
export function poll(fn: () => void, ms: number) {
  const id = setInterval(() => { if (document.visibilityState === "visible") fn(); }, ms);
  const vis = () => { if (document.visibilityState === "visible") fn(); };
  document.addEventListener("visibilitychange", vis);
  return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); };
}

/** Reads a video's length and grabs a still frame (JPEG) to preview it and to show the assistant. */
export function videoInfo(file: File): Promise<{ seconds: number; poster: Blob | null }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    let seconds = 0, done = false;
    const finish = (poster: Blob | null) => { if (done) return; done = true; clearTimeout(timer); URL.revokeObjectURL(url); resolve({ seconds, poster }); };
    const timer = setTimeout(() => finish(null), 8000); // some formats can't be previewed in this browser; still allow the upload
    v.onloadedmetadata = () => {
      seconds = Number.isFinite(v.duration) ? v.duration : 0;
      v.currentTime = Math.min(1, seconds / 2 || 0);
    };
    v.onseeked = () => {
      try {
        const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(v.videoWidth * scale)); c.height = Math.max(1, Math.round(v.videoHeight * scale));
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => finish(b), "image/jpeg", 0.8);
      } catch { finish(null); }
    };
    v.onerror = () => {
      if (done) return;
      done = true; clearTimeout(timer); URL.revokeObjectURL(url);
      if (file.type.startsWith("video/")) resolve({ seconds: 0, poster: null }); else reject(new Error("That file isn't a video we can read."));
    };
  });
}


/**
 * Sends an error the person saw to TrustiHost's error log (Owner Portal → Errors). Never throws, never blocks.
 * Signed-out (401) answers aren't errors worth logging.
 */
export function reportError(message: string, status?: number | null, url?: string, kind: "screen" | "crash" = "screen") {
  try {
    if (typeof window === "undefined" || status === 401 || (url && url.startsWith("/api/errors"))) return;
    const page = window.location.pathname + (url ? ` → ${url.split("?")[0]}` : "");
    void fetch("/api/errors", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: String(message).slice(0, 600), status: status ?? null, page, kind }) }).catch(() => {});
  } catch { /* ignore */ }
}
