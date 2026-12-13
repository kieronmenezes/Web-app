"use client";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, ago } from "@/components/client";

type Status = { connected: false } | { connected: true; properties: number; bookings: number; syncedAt: string | null; error: string | null };
type Sync = { properties: number; added: number; linked: number; imported: number; removed: number; skipped: number } | { error: string };

/** Connect Hospitable with a Personal Access Token and import its properties and reservations. */
export default function HospitableConnect({ onChange }: { onChange?: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const load = useCallback(() => api<Status>("/api/hospitable").then(setSt).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);

  const said = (s: Sync | undefined) => !s ? "" : "error" in s ? `Connected, but the first import didn't finish: ${s.error}`
    : `Found ${s.properties} propert${s.properties === 1 ? "y" : "ies"} in Hospitable (${s.added} new here${s.linked ? `, ${s.linked} matched to listings you already had` : ""}) and ${s.imported} reservation${s.imported === 1 ? "" : "s"}.${s.removed ? ` ${s.removed} cancelled or removed.` : ""}`;
  async function act(action: string, body: Record<string, unknown> = {}) {
    setBusy(action); setErr(""); setMsg("");
    try {
      const r = await api<{ status: Status; sync?: Sync }>("/api/hospitable", { body: { action, ...body } });
      setSt(r.status); setMsg(action === "disconnect" ? "Hospitable disconnected. Listings stay; their Hospitable bookings were removed." : said(r.sync));
      if (action === "connect") setToken("");
      onChange?.();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  if (!st) return <p className="muted small">{err || "Loading…"}</p>;
  return (
    <div className="hz">
      {st.connected ? (<>
        <div className="hz-stat">
          <span className={`ig-dot${st.error ? "" : " ok"}`} aria-hidden="true" />
          <div className="grow">
            <b>Connected</b>
            <p className="muted small">{st.properties} propert{st.properties === 1 ? "y" : "ies"} linked · {st.bookings} current or upcoming reservation{st.bookings === 1 ? "" : "s"}{st.syncedAt ? ` · checked ${ago(st.syncedAt)}` : ""}. New and cancelled reservations come in every 30 minutes.</p>
            {st.error && <p className="callout small">{st.error}</p>}
          </div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button className="mx-fix" disabled={!!busy} onClick={() => act("sync")}>{busy === "sync" ? "Importing…" : "Import now"}</button>
          <Link className="btn" href="/channels">Open calendar</Link>
          <Link className="btn" href="/staff/properties">Open listings</Link>
          <button className="btn" style={{ color: "var(--red)" }} disabled={!!busy} onClick={async () => { if ((await confirmBox("Disconnect Hospitable? Your listings stay, but bookings imported from Hospitable are removed from TrustiHost."))) act("disconnect"); }}>Disconnect</button>
        </div>
      </>) : (<>
        <ol className="hz-steps small">
          <li>In Hospitable, open <b>Apps</b> → <b>API access</b> (or <b>Settings → API</b>) and create a <b>Personal Access Token</b> with read access to properties and reservations.</li>
          <li>Copy the token and paste it below. It&apos;s stored encrypted and only used to read your properties and reservations. Nothing is changed in Hospitable.</li>
        </ol>
        <div className="gl-box">
          <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste your Hospitable token" aria-label="Hospitable Personal Access Token" />
          <button className="mx-fix" disabled={!!busy || token.trim().length < 20} onClick={() => act("connect", { token })}>{busy === "connect" ? "Connecting…" : "Connect"}</button>
        </div>
      </>)}
      {msg && <p className="callout ok small">{msg}</p>}
      {err && <p className="callout small">{err}</p>}
    </div>
  );
}
