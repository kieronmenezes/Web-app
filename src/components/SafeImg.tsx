"use client";
import { useState, type ReactNode } from "react";

/** A photo that quietly shows `fallback` (the listing's initials) instead of a broken-image box when it can't load. */
export default function SafeImg({ src, className, fallback, width }: { src: string; className?: string; fallback: ReactNode; width?: number }) {
  const [bad, setBad] = useState(false);
  if (bad) return <>{fallback}</>;
  const url = width && src.startsWith("/api/property-photo/") ? `${src}?w=${width}` : src;
  return <img className={className} src={url} alt="" loading="lazy" onError={() => setBad(true)} />;
}
