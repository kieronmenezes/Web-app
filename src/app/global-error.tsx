"use client";
import { useEffect } from "react";
import { isStaleBuild, reloadOnce } from "@/components/recover";

/** Last resort when the whole app fails to load: reload once after an update, otherwise offer a Reload button. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { console.error(error); if (isStaleBuild(error)) reloadOnce(); }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)", color: "#fff", fontFamily: "Nunito, system-ui, sans-serif", padding: 16, textAlign: "center" }}>
        <div style={{ maxWidth: 420 }}>
          <h2 style={{ margin: "0 0 8px" }}>TrustiHost needs a reload</h2>
          <p style={{ margin: "0 0 16px", opacity: 0.85 }}>It may have just been updated. Your saved work is safe.</p>
          <button onClick={() => window.location.reload()} style={{ font: "inherit", fontWeight: 700, padding: "10px 22px", borderRadius: 999, border: 0, background: "#fff", color: "#140f26", cursor: "pointer" }}>Reload</button>
        </div>
      </body>
    </html>
  );
}
