"use client";
import { api } from "./client";
import { isNativeApp } from "./app-mode";

/** Pop-up notifications in this browser (Chrome, Edge, Firefox, Safari on Mac; on iPhone the TrustiHost app does this instead). */
export type BrowserPush = "unsupported" | "app" | "denied" | "off" | "on";

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function reg() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function browserPushState(): Promise<BrowserPush> {
  if (isNativeApp()) return "app";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const r = await navigator.serviceWorker.getRegistration("/");
  return (await r?.pushManager.getSubscription()) ? "on" : "off";
}

const b64 = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Asks permission (must be called from a click) and saves this browser. */
export async function enableBrowserPush(): Promise<BrowserPush> {
  if (!supported()) return "unsupported";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  const r = await reg();
  await navigator.serviceWorker.ready;
  const { key } = await api<{ key: string }>("/api/push/web");
  let sub = await r.pushManager.getSubscription();
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  await api("/api/push/web", { body: { subscription: sub.toJSON() } });
  return "on";
}

export async function disableBrowserPush() {
  if (!supported()) return;
  const r = await navigator.serviceWorker.getRegistration("/");
  const sub = await r?.pushManager.getSubscription();
  if (sub) { await api("/api/push/web", { method: "DELETE", body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
}

/** Keeps an existing browser sign-up fresh (and tied to whoever is signed in now). Call once per page load. */
export async function refreshBrowserPush() {
  if (isNativeApp() || !supported() || Notification.permission !== "granted") return;
  try {
    const r = await reg();
    const sub = await r.pushManager.getSubscription();
    if (sub) await api("/api/push/web", { body: { subscription: sub.toJSON() } });
    navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.type === "th:notification") window.dispatchEvent(new Event("th:counts")); });
  } catch { /* ignore */ }
}
