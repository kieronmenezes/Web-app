"use client";
import { useState } from "react";

/** Long text cut to a few lines, with "Show more". */
export function MoreText({ text, lines = 4 }: { text: string; lines?: number }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 320 || text.split("\n").length > lines;
  return (<>
    <div className={`st-more-text${open || !long ? " open" : ""}`} style={{ ["--lines" as string]: lines }}>{text.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</div>
    {long && <button type="button" className="st-btn ghost st-sm" onClick={() => setOpen(!open)}>{open ? "Show less" : "Show more"}</button>}
  </>);
}

/** A list that shows the first few items and a button for the rest. */
export function MoreList({ children, count, show, label }: { children: React.ReactNode[]; count: number; show: number; label: string }) {
  const [open, setOpen] = useState(false);
  return (<>
    {open ? children : children.slice(0, show)}
    {count > show && <button type="button" className="st-btn ghost st-sm st-span" onClick={() => setOpen(!open)}>{open ? "Show less" : label}</button>}
  </>);
}
