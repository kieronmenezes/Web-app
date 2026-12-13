"use client";

/**
 * A short burst of confetti from a point on the screen (where something was ticked off). Skipped for anyone whose
 * device asks for reduced motion. Pieces are plain DOM elements animated with CSS and removed afterwards.
 */
const COLOURS = ["#1f8a4c", "#7fe0a6", "#ffd24a", "#ff8a3d", "#ef6f6c", "#4c8df6", "#9b7bea"];

export function confetti(x?: number, y?: number, pieces = 34) {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div");
  box.className = "cf-box";
  box.setAttribute("aria-hidden", "true");
  box.style.left = `${x ?? window.innerWidth / 2}px`;
  box.style.top = `${y ?? window.innerHeight / 3}px`;
  for (let i = 0; i < pieces; i++) {
    const p = document.createElement("i");
    const angle = Math.random() * Math.PI * 2;
    const dist = 60 + Math.random() * 130;
    p.style.setProperty("--x", `${Math.cos(angle) * dist}px`);
    p.style.setProperty("--y", `${Math.sin(angle) * dist - 40}px`);
    p.style.setProperty("--r", `${Math.round(Math.random() * 720 - 360)}deg`);
    p.style.setProperty("--d", `${(0.9 + Math.random() * 0.6).toFixed(2)}s`);
    p.style.background = COLOURS[i % COLOURS.length];
    if (i % 3 === 0) p.style.borderRadius = "50%";
    if (i % 4 === 1) { p.style.width = "5px"; p.style.height = "11px"; }
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 1700);
}

/** Confetti from the middle of an element. */
export function confettiFrom(el: Element | null | undefined) {
  if (!el) return confetti();
  const r = el.getBoundingClientRect();
  confetti(r.left + r.width / 2, r.top + r.height / 2);
}
