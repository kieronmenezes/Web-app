"use client";
import { useEffect } from "react";
import { isStaleBuild, reloadOnce } from "./recover";
import { reportError } from "./client";

/** Catches "old version" errors that happen outside a page (e.g. while moving to another page) and reloads once. */
export default function StaleReload() {
  useEffect(() => {
    // Page crashes (not "old version" reloads, and not browser-extension noise) go to the owner's error log.
    const crash = (msg: string) => { if (msg && !/ResizeObserver loop|Script error\.?$|extension:\/\//i.test(msg)) reportError(msg, null, undefined, "crash"); };
    const onErr = (e: ErrorEvent) => { if (isStaleBuild(e.error ?? e.message)) reloadOnce(); else crash(String(e.message || e.error)); };
    const onRej = (e: PromiseRejectionEvent) => { if (isStaleBuild(e.reason)) reloadOnce(); else if (!(e.reason && typeof e.reason === "object" && "status" in e.reason)) crash(String((e.reason as Error)?.message ?? e.reason)); };
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => { window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onRej); };
  }, []);
  return null;
}
