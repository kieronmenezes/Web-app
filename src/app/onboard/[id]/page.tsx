"use client";
import { use, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/components/client";
import { ITEMS, ITEM, SECTIONS, type ItemStatus } from "@/lib/onboarding-items";
import { Icon, Ring, Sheet, ItemForm, StatusPill, ExpiryPill, fmtDate, type Answer, type OFile } from "@/app/onboarding/kit";

type Data = {
  host: string;
  onboarding: { name: string; address: string; city: string; postcode: string; source: string; contact_name: string; items: string[]; note: string; due_date: string | null; submitted_at: string | null; status: string };
  answers: Record<string, Answer>;
  files: OFile[];
  summary: { total: number; provided: number; approved: number; progress: number };
};

function readToken(id: string) {
  const k = `th_onboard_${id}`;
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("k");
  try { if (fromHash) localStorage.setItem(k, fromHash); return fromHash ?? localStorage.getItem(k); } catch { return fromHash; }
}

const DOT: Record<ItemStatus, string> = { todo: "", submitted: "sent", approved: "ok", changes: "bad", skipped: "ok" };

export default function LandlordOnboarding({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => { setToken(readToken(id)); }, [id]);
  const load = useCallback(async () => {
    if (!token) return;
    try { setD(await api<Data>(`/api/onboard/${id}`, { token })); setErr(""); } catch (e) { setErr((e as Error).message); }
  }, [id, token]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (d) document.title = `Hand over ${d.onboarding.name} · ${d.host}`; }, [d]);

  const itemApi = useMemo(() => (key: string) => ({
    save: (body: Record<string, unknown>) => api(`/api/onboard/${id}/items/${key}`, { method: "PUT", body, token }),
    upload: async (files: File[]) => { const form = new FormData(); files.forEach((f) => form.append("file", f)); await api(`/api/onboard/${id}/files?item=${key}`, { form, token }); await load(); },
    remove: async (f: OFile) => { await api(`/api/onboard/${id}/files?file=${f.id}`, { method: "DELETE", token }); await load(); },
    canRemove: (f: OFile) => !!f.mine,
  }), [id, token, load]);

  if (token === null) return <Shell host=""><div className="ob-card ob-center"><Icon name="link" size={28} /><h1>This link is incomplete</h1><p className="muted">Open the full link from your message, or ask for a new one.</p></div></Shell>;
  if (!d) return <Shell host="">{err ? <div className="ob-card ob-center"><Icon name="warn" size={28} /><h1>We can&apos;t open this</h1><p className="muted">{err}</p></div> : <div className="ob-center"><span className="spin" /></div>}</Shell>;

  const o = d.onboarding;
  const first = o.contact_name.split(/\s+/)[0];
  const items = ITEMS.filter((i) => o.items.includes(i.key));
  const sections = SECTIONS.map((s) => ({ ...s, items: items.filter((i) => i.section === s.key) })).filter((s) => s.items.length);
  const left = items.filter((i) => (d.answers[i.key]?.status ?? "todo") === "todo" || d.answers[i.key]?.status === "changes");
  const changes = items.filter((i) => d.answers[i.key]?.status === "changes");
  const done = left.length === 0;
  const submitted = !!o.submitted_at && !changes.length;
  const current = open ? ITEM[open] : null;

  async function submit() {
    setSending(true);
    try { await api(`/api/onboard/${id}`, { body: { action: "submit" }, token }); setSent(true); await load(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    catch (e) { setErr((e as Error).message); } finally { setSending(false); }
  }

  return (
    <Shell host={d.host}>
      <section className="ob-hero">
        <div className="grow">
          <p className="ob-eyebrow">{o.source === "agent" ? "Property handover · for the letting agent" : "Property handover"}</p>
          <h1>{first ? `Hi ${first}, let's hand over ${o.name}` : `Let's hand over ${o.name}`}</h1>
          <p className="ob-addr">{[o.address, o.city, o.postcode].filter(Boolean).join(", ")}</p>
          {o.note && <blockquote className="ob-quote"><span>{d.host}</span>{o.note}</blockquote>}
          <div className="ob-meta">
            <span><Icon name="clock" size={15} />{o.due_date ? `Please finish by ${fmtDate(o.due_date)}` : "Save as you go: come back any time with this link"}</span>
          </div>
        </div>
        <div className="ob-hero-ring">
          <Ring p={d.summary.progress} size={104} color="#30d158" />
          <span>{d.summary.provided} of {d.summary.total} done</span>
        </div>
      </section>

      {(sent || submitted) && (
        <div className="ob-card ob-done-card">
          <span className="ob-done-ic"><Icon name="check" size={26} stroke={3} /></span>
          <div><h2>Thank you{first ? `, ${first}` : ""}</h2><p className="muted">{d.host} has everything you sent and will check through it. If anything needs updating, it&apos;ll show here and they&apos;ll let you know. When a certificate is renewed, add the new one here.</p></div>
        </div>
      )}
      {changes.length > 0 && (
        <div className="ob-card ob-alert"><Icon name="info" size={20} /><div><b>{d.host} asked for {changes.length === 1 ? "one update" : `${changes.length} updates`}</b><p className="muted small">{changes.map((c) => c.title).join(", ")}</p></div></div>
      )}

      {items.some((i) => i.compliance) && (
        <div className="ob-card ob-rules">
          <span className="ob-rules-ic"><Icon name="shield" size={22} /></span>
          <div>
            <b>UK letting rules are changing</b>
            <p className="muted small">Safety certificates, energy ratings and short-let registration are all tightening. Add each certificate once and {d.host} will keep track of when it runs out, and ask you for the new one in good time.</p>
          </div>
        </div>
      )}

      {sections.map((s) => {
        const n = s.items.filter((i) => !["todo", "changes"].includes(d.answers[i.key]?.status ?? "todo")).length;
        return (
          <section key={s.key} className="ob-section">
            <header>
              <span className="ios-icon sm" style={{ background: s.color }}><Icon name={s.icon} size={18} /></span>
              <div className="grow"><h2>{s.title}</h2><p className="muted small">{s.blurb}</p></div>
              <span className={`ob-count${n === s.items.length ? " full" : ""}`}>{n}/{s.items.length}</span>
            </header>
            <div className="ios-group">
              {s.items.map((i) => {
                const a = d.answers[i.key]; const st: ItemStatus = a?.status ?? "todo";
                const nf = d.files.filter((f) => f.item_key === i.key).length;
                return (
                  <button key={i.key} className="ios-cell ob-item" onClick={() => setOpen(i.key)}>
                    <span className={`ob-dot ${DOT[st]}`} aria-hidden="true">{st === "approved" || st === "skipped" || st === "submitted" ? <Icon name="check" size={13} stroke={3} /> : null}</span>
                    <span className="grow ob-item-t"><b>{i.title}</b><small className="muted">{st === "changes" && a?.host_note ? a.host_note : i.short}</small>
                      <span className="ob-item-tags">{st !== "todo" && <StatusPill s={st} landlord />}{a?.expires_on && <ExpiryPill date={a.expires_on} />}{nf > 0 && <span className="ios-pill plain">{nf} file{nf > 1 ? "s" : ""}</span>}</span>
                    </span>
                    <Icon name="chev" size={16} />
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      <div className="ob-finish">
        {done ? (
          <>
            <p><b>{submitted ? "All sent." : "That's everything."}</b> {submitted ? "You can still update anything above." : `Send it over and ${d.host} will check through it.`}</p>
            {!submitted && <button className="ios-btn ob-big" onClick={submit} disabled={sending}>{sending ? <span className="spin" /> : <Icon name="send" />}Send to {d.host}</button>}
          </>
        ) : (
          <>
            <p><b>{left.length} still to do.</b> Everything saves as you go. You can close this page and come back with the same link.</p>
            {d.summary.provided > 0 && !submitted && <button className="ios-btn ghost" onClick={submit} disabled={sending}>Send what I have so far</button>}
          </>
        )}
        {err && <p className="callout small">{err}</p>}
      </div>

      <footer className="ob-foot muted small">
        <Icon name="shield" size={14} /> Private to you and {d.host}. Codes and passwords are encrypted. This checklist is a guide to UK rules, not legal advice.
      </footer>

      {current && (
        <Sheet title={current.title} sub={current.short} onClose={() => setOpen(null)}>
          <ItemForm key={current.key} item={current} mode="landlord" answer={d.answers[current.key]} files={d.files.filter((f) => f.item_key === current.key)}
            api={itemApi(current.key)} locked={d.answers[current.key]?.status === "approved"}
            onSaved={async () => { await load(); setOpen(null); }} />
        </Sheet>
      )}
    </Shell>
  );
}

function Shell({ host, children }: { host: string; children: React.ReactNode }) {
  return (
    <div className="ios ob-land">
      <header className="ob-top">
        <span className="ob-brand">{host || " "}</span>
        <span className="ob-secure"><Icon name="shield" size={14} />Secure handover</span>
      </header>
      <main className="ob-wrap">{children}</main>
    </div>
  );
}
