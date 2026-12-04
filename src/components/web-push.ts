"use client";
import { api } from "./client";
import { isInstalledWebApp, isIOS, isNativeApp } from "./app-mode";

/**
 * Pop-up notifications on this device: computers, Android, and iPhones (iOS 16.4+) once TrustiHost has been added to
 * the Home Screen and opened from there. "install" means an iPhone in Safari, which first needs Add to Home Screen.
 */
export type BrowserPush = "unsupported" | "install" | "app" | "denied" | "off" | "on";

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function reg() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function browserPushState(): Promise<BrowserPush> {
  if (isNativeApp()) return "app";
  if (!supported()) return isIOS() && !isInstalledWebApp() ? "install" : "unsupported";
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

/** Shows the number of unread alerts on the Home Screen icon (installed app only), and clears it when all are read. */
export function setIconBadge(n: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try { if (n > 0) nav.setAppBadge?.(n)?.catch(() => {}); else nav.clearAppBadge?.()?.catch(() => {}); } catch { /* not supported */ }
}
