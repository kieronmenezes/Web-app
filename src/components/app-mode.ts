"use client";
import { useEffect, useState } from "react";
import { api } from "./client";

/**
 * "App mode": the page is running inside the TrustiHost iPhone app (or was opened from /app, e.g. added to the home screen).
 * The app adds "TrustiHostApp" to its browser name, so we can tell it apart from Safari.
 */
export function isNativeApp() {
  return typeof navigator !== "undefined" && /TrustiHostApp/.test(navigator.userAgent);
}
/** Opened from the Home Screen icon (installed web app), rather than in a browser tab. */
export function isInstalledWebApp() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}
/** An iPhone or iPad browser (iPads report themselves as Macs, but have touch). */
export function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
export function isAppMode() {
  if (typeof window === "undefined") return false;
  if (isNativeApp() || isInstalledWebApp()) return true;
  try { return localStorage.getItem("th_app") === "1"; } catch { return false; }
}
/** True inside the App Store app. Sign-up and payment are hidden there: Apple only allows in-app purchases for
 * subscriptions bought inside an app, so TrustiHost's are bought and managed on the website instead. */
export function useNativeApp() {
  const [native, setNative] = useState(false);
  useEffect(() => { setNative(isNativeApp()); }, []);
  return native;
}
export function markAppMode() { try { localStorage.setItem("th_app", "1"); } catch { /* private mode */ } }

type Listener = { remove: () => void };
type PushPlugin = {
  checkPermissions: () => Promise<{ receive: string }>;
  requestPermissions: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  addListener: (ev: string, fn: (x: { value?: string; notification?: { data?: { url?: string } } }) => void) => Promise<Listener> | Listener;
};
const plugin = (): PushPlugin | null => (window as unknown as { Capacitor?: { Plugins?: { PushNotifications?: PushPlugin } } }).Capacitor?.Plugins?.PushNotifications ?? null;

let started = false;
/** Asks the phone for notification permission and tells TrustiHost where to send this person's notifications. */
export async function startPush(onOpen: (url: string) => void) {
  const p = plugin();
  if (!p || started) return;
  started = true;
  try {
    await p.addListener("registration", (t) => {
      if (!t.value) return;
      try { localStorage.setItem("th_push", t.value); } catch { /* ignore */ }
      api("/api/push/register", { body: { token: t.value, platform: "ios" } }).catch(() => {});
    });
    await p.addListener("pushNotificationActionPerformed", (a) => { const u = a.notification?.data?.url; if (u && u.startsWith("/")) onOpen(u); });
    let perm = await p.checkPermissions();
    if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") perm = await p.requestPermissions();
    if (perm.receive === "granted") await p.register();
  } catch (e) { console.warn("push setup failed", e); }
}

/** Stops notifications to this phone for the person signing out. */
export async function stopPush() {
  let token: string | null = null;
  try { token = localStorage.getItem("th_push"); } catch { /* ignore */ }
  if (token) await api("/api/push/register", { method: "DELETE", body: { token } }).catch(() => {});
}
