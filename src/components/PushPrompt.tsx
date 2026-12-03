"use client";
import { useEffect, useState } from "react";
import { browserPushState, enableBrowserPush, type BrowserPush } from "./web-push";

/** Offers pop-up alerts on this computer or browser, if they aren't on yet. Hidden once on, blocked, or dismissed. */
export default function PushPrompt({ text = "Know the moment a message or clean comes in, even when TrustiHost isn't open." }: { text?: string }) {
  const [st, setSt] = useState<BrowserPush | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem("th_push_later") && Date.now() - Number(localStorage.getItem("th_push_later")) < 7 * 864e5) setHidden(true); } catch { /* ignore */ }
    browserPushState().then(setSt);
  }, []);
  if (st !== "off" || hidden) return null;
  return (
    <div className="nt-prompt" role="region" aria-label="Pop-up alerts">
      <span aria-hidden="true">🔔</span>
      <div className="grow"><b>Get pop-up alerts on this device</b><p className="small">{text}</p></div>
      <button className="ios-btn" onClick={async () => setSt(await enableBrowserPush().catch(() => "off" as const))}>Turn on</button>
      <button className="nt-later" aria-label="Not now" onClick={() => { setHidden(true); try { localStorage.setItem("th_push_later", String(Date.now())); } catch { /* ignore */ } }}>×</button>
    </div>
  );
}
