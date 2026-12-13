"use client";

/**
 * A short burst of confetti from a point on the screen (where something was ticked off). Skipped for anyone whose
 * device asks for reduced motion. Pieces are plain DOM elements animated with CSS and removed afterwards.
 */
const COLOURS = ["#131596", "#7174ee", "#ffd24a", "#ff8a3d", "#ef6f6c", "#4c8df6", "#9b7bea"];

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

/** A shower of confetti falling from the top of the whole screen, for big moments (a new listing is ready). */
export function confettiRain(pieces = 150, seconds = 3.2) {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div");
  box.className = "cf-rain";
  box.setAttribute("aria-hidden", "true");
  for (let i = 0; i < pieces; i++) {
    const p = document.createElement("i");
    p.style.left = `${Math.random() * 100}%`;
    p.style.setProperty("--sway", `${Math.round(Math.random() * 120 - 60)}px`);
    p.style.setProperty("--r", `${Math.round(Math.random() * 1080 - 540)}deg`);
    p.style.setProperty("--d", `${(seconds * (0.7 + Math.random() * 0.5)).toFixed(2)}s`);
    p.style.animationDelay = `${(Math.random() * seconds * 0.45).toFixed(2)}s`;
    p.style.background = COLOURS[i % COLOURS.length];
    if (i % 3 === 0) p.style.borderRadius = "50%";
    if (i % 4 === 1) { p.style.width = "6px"; p.style.height = "14px"; }
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), seconds * 1000 * 1.75 + 500);
}
