"use client";
import { useEffect, useState } from "react";
import { isStaleBuild, reloadOnce } from "@/components/recover";

/** Shown instead of a blank "Application error" page when something on a page fails. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [reloading, setReloading] = useState(false);
  useEffect(() => {
    console.error(error);
    if (isStaleBuild(error)) setReloading(reloadOnce());
  }, [error]);
  return (
    <main className="wrap" style={{ minHeight: "60vh", display: "grid", placeItems: "center" }}>
      <div className="panel" style={{ maxWidth: 440, textAlign: "center", display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
        <h2 style={{ margin: 0 }}>{reloading ? "Loading the latest version…" : "Something went wrong on this page"}</h2>
        {!reloading && <p className="muted" style={{ margin: 0 }}>TrustiHost may have just been updated. Reloading usually fixes it. Your saved work is safe.</p>}
        {!reloading && <p className="muted small" style={{ margin: 0, wordBreak: "break-word" }}>Details for support: {typeof window !== "undefined" ? window.location.pathname : ""} · {String(error?.message || "unknown").slice(0, 160)}{error?.digest ? ` · ${error.digest}` : ""}</p>}
        {!reloading && <div style={{ display: "flex", gap: 8 }}>
          <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
          <button className="btn" onClick={() => reset()}>Try again</button>
        </div>}
      </div>
    </main>
  );
}
