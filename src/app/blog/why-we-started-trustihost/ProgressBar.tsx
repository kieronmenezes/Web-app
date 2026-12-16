"use client";
import { useEffect, useRef } from "react";

/** Thin reading-progress bar across the top of the founder story. */
export default function ProgressBar() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement.scrollHeight - innerHeight;
      if (ref.current) ref.current.style.transform = `scaleX(${h > 0 ? scrollY / h : 0})`;
    };
    addEventListener("scroll", on, { passive: true });
    on();
    return () => removeEventListener("scroll", on);
  }, []);
  return <div id="bar" ref={ref} aria-hidden="true" />;
}
