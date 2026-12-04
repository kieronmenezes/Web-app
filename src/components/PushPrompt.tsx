"use client";
import { useEffect, useState } from "react";
import { browserPushState, enableBrowserPush, type BrowserPush } from "./web-push";

/** The steps an iPhone needs before it can show TrustiHost alerts (Apple only allows them for Home Screen apps). */
export function IPhoneSteps() {
  return (
    <ol className="nt-steps small">
      <li>Tap the <b>Share</b> button <span aria-hidden="true">(the square with an arrow)</span> at the bottom of Safari.</li>
      <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
      <li>Open <b>TrustiHost</b> from the new icon on your Home Screen and sign in.</li>
      <li>Tap <b>Turn on</b> when TrustiHost offers alerts, then <b>Allow</b>.</li>
    </ol>
  );
}

/** Offers pop-up alerts on this device, if they aren't on yet. Hidden once on, blocked, or dismissed. */
export default function PushPrompt({ text = "Know the moment a message or clean comes in, even when TrustiHost isn't open." }: { text?: string }) {
  const [st, setSt] = useState<BrowserPush | null>(null);
  const [hidden, setHidden] = useState(false);
  const [steps, setSteps] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem("th_push_later") && Date.now() - Number(localStorage.getItem("th_push_later")) < 7 * 864e5) setHidden(true); } catch { /* ignore */ }
    browserPushState().then(setSt);
  }, []);
  if ((st !== "off" && st !== "install") || hidden) return null;
  const later = () => { setHidden(true); try { localStorage.setItem("th_push_later", String(Date.now())); } catch { /* ignore */ } };
  if (st === "install") return (
    <div className="nt-prompt nt-top" role="region" aria-label="Alerts on this iPhone">
      <span aria-hidden="true">🔔</span>
      <div className="grow">
        <b>Get alerts on this iPhone</b>
        <p className="small">Add TrustiHost to your Home Screen to get an alert the moment a cleaner messages you, even when it&apos;s closed.</p>
        {steps && <IPhoneSteps />}
      </div>
      {!steps && <button className="ios-btn" onClick={() => setSteps(true)}>Show me how</button>}
      <button className="nt-later" aria-label="Not now" onClick={later}>×</button>
    </div>
  );
  return (
    <div className="nt-prompt" role="region" aria-label="Pop-up alerts">
      <span aria-hidden="true">🔔</span>
      <div className="grow"><b>Get pop-up alerts on this device</b><p className="small">{text}</p></div>
      <button className="ios-btn" onClick={async () => setSt(await enableBrowserPush().catch(() => "off" as const))}>Turn on</button>
      <button className="nt-later" aria-label="Not now" onClick={later}>×</button>
    </div>
  );
}
