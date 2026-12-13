"use client";
import { useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * TrustiHost's own confirm / alert / prompt boxes, replacing the browser's grey pop-ups.
 * Call them like the browser ones, but await them: `if (!(await confirmBox("Delete this note?"))) return;`
 */

type Opts = { title?: string; ok?: string; cancel?: string; danger?: boolean };
type Req = { kind: "confirm" | "alert" | "prompt"; message: string; value?: string; opts: Opts; done: (v: boolean | string | null) => void };

let root: Root | null = null;
let push: ((r: Req) => void) | null = null;
const queue: Req[] = [];

function mount() {
  if (root || typeof document === "undefined") return;
  const el = document.createElement("div");
  el.id = "th-dialogs";
  document.body.appendChild(el);
  root = createRoot(el);
  root.render(<Host />);
}

function ask(r: Omit<Req, "done">): Promise<boolean | string | null> {
  return new Promise((done) => {
    const req = { ...r, done } as Req;
    mount();
    if (push) push(req); else queue.push(req);
  });
}

export const confirmBox = (message: string, opts: Opts = {}) => ask({ kind: "confirm", message, opts }) as Promise<boolean>;
export const alertBox = (message: string, opts: Opts = {}) => ask({ kind: "alert", message, opts }).then(() => undefined);
export const promptBox = (message: string, value = "", opts: Opts = {}) => ask({ kind: "prompt", message, value, opts }) as Promise<string | null>;

const DANGER = /^(delete|remove|disconnect|cancel|stop|archive|ungroup|withdraw|merge|switch off)\b/i;
const VERB = /^(delete|remove|disconnect|cancel|stop|archive|ungroup|withdraw|merge|switch off|switch|send|ask|move|add)\b/i;

/** Splits "Question?\n\nDetails" into a title and body, and picks a button label from the question's first word. */
function shape(r: Req) {
  const text = r.message.trim();
  let title = r.opts.title ?? "";
  let body = text;
  if (!title) {
    const m = text.match(/^([^\n]*?[?.!])(?:\s+|$)([\s\S]*)$/);
    if (m && m[1].length <= 140) { title = m[1]; body = m[2]; } else { title = ""; }
  }
  const verb = (title || text).match(VERB)?.[1];
  const ok = r.opts.ok ?? (r.kind === "alert" ? "OK" : r.kind === "prompt" ? "Save" : verb ? verb[0].toUpperCase() + verb.slice(1).toLowerCase() : "Continue");
  const danger = r.opts.danger ?? (r.kind === "confirm" && DANGER.test(title || text));
  return { title, body: body.trim(), ok, danger, cancel: r.opts.cancel ?? (r.kind === "alert" ? null : verb?.toLowerCase() === "cancel" ? "Keep it" : "Cancel") };
}

/** Body text: paragraphs, with “quoted” passages shown as a message preview and {placeholders} as chips. */
function Body({ text }: { text: string }) {
  if (!text) return null;
  return <>{text.split(/\n{2,}/).map((para, i) => {
    const q = para.trim().match(/^[“"]([\s\S]*)[”"]$/);
    const parts = (q ? q[1] : para).split(/(\{[a-z]+\}|\[[a-z ]+\])/i);
    const inner = parts.map((x, j) => /^(\{[a-z]+\}|\[[a-z ]+\])$/i.test(x) ? <span key={j} className="thd-chip">{x.replace(/^[{[]|[}\]]$/g, "")}</span> : <span key={j}>{x}</span>);
    return q ? <blockquote key={i} className="thd-quote">{inner}</blockquote> : <p key={i}>{inner}</p>;
  })}</>;
}

function Host() {
  const [list, setList] = useState<Req[]>([]);
  const cur = list[0] ?? null;
  const [val, setVal] = useState("");
  const okRef = useRef<HTMLButtonElement>(null);
  const inRef = useRef<HTMLInputElement>(null);
  const back = useRef<Element | null>(null);

  useEffect(() => {
    push = (r) => setList((l) => [...l, r]);
    if (queue.length) setList(queue.splice(0));
    return () => { push = null; };
  }, []);

  useEffect(() => {
    if (!cur) return;
    setVal(cur.value ?? "");
    back.current = document.activeElement;
    const t = setTimeout(() => (cur.kind === "prompt" ? inRef.current?.select() : okRef.current?.focus()), 30);
    document.documentElement.classList.add("thd-open");
    return () => { clearTimeout(t); document.documentElement.classList.remove("thd-open"); };
  }, [cur]);

  if (!cur) return null;
  const s = shape(cur);
  const finish = (v: boolean | string | null) => {
    cur.done(v);
    (back.current as HTMLElement | null)?.focus?.();
    setList((l) => l.slice(1));
  };
  const yes = () => finish(cur.kind === "prompt" ? val : cur.kind === "confirm" ? true : null);
  const no = () => finish(cur.kind === "prompt" ? null : cur.kind === "confirm" ? false : null);

  return (
    <div className="thd-back" onMouseDown={(e) => { if (e.target === e.currentTarget) no(); }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); no(); }
        if (e.key === "Tab") { // keep focus inside the box
          const f = [...e.currentTarget.querySelectorAll<HTMLElement>("button, input")];
          const i = f.indexOf(document.activeElement as HTMLElement);
          if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1]?.focus(); }
          else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0]?.focus(); }
        }
      }}>
      <div className={`thd${s.danger ? " danger" : ""}`} role={cur.kind === "alert" ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby="thd-t" aria-describedby="thd-b">
        <span className="thd-ico" aria-hidden="true">{s.danger ? "!" : cur.kind === "alert" ? "i" : "?"}</span>
        <h2 id="thd-t">{s.title || s.body}</h2>
        <div id="thd-b" className="thd-body">{s.title ? <Body text={s.body} /> : null}</div>
        {cur.kind === "prompt" && <input ref={inRef} className="thd-in" value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") yes(); }} aria-label={s.title || "Value"} />}
        <div className="thd-acts">
          {s.cancel && <button type="button" className="thd-btn ghost" onClick={no}>{s.cancel}</button>}
          <button type="button" ref={okRef} className={`thd-btn ${s.danger ? "red" : "go"}`} onClick={yes}>{s.ok}</button>
        </div>
      </div>
    </div>
  );
}
