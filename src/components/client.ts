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
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status}). Check your connection and try again.`), { status: res.status });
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
export type SavedReport = { id: string; token: string; title: string; property: string; at: number };
export function savedReports(): SavedReport[] {
  try { return JSON.parse(localStorage.getItem("th_reports") || "[]"); } catch { return []; }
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
