"use client";
import { useEffect } from "react";
import { isStaleBuild, reloadOnce } from "./recover";

/** Catches "old version" errors that happen outside a page (e.g. while moving to another page) and reloads once. */
export default function StaleReload() {
  useEffect(() => {
    const onErr = (e: ErrorEvent) => { if (isStaleBuild(e.error ?? e.message)) reloadOnce(); };
    const onRej = (e: PromiseRejectionEvent) => { if (isStaleBuild(e.reason)) reloadOnce(); };
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => { window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onRej); };
  }, []);
  return null;
}
