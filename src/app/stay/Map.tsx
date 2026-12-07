"use client";
import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

type Pin = { lat: number; lng: number; label: string; href?: string };
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A street map (OpenStreetMap) with a pin for each home. */
export default function StayMap({ pins, zoom = 15 }: { pins: Pin[]; zoom?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(pins);
  useEffect(() => {
    let map: import("leaflet").Map | null = null, gone = false;
    import("leaflet").then((L) => {
      if (gone || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      const icon = L.divIcon({ className: "st-pin", html: "<span></span>", iconSize: [44, 44], iconAnchor: [22, 22] });
      for (const p of pins) L.marker([p.lat, p.lng], { icon, title: p.label }).addTo(map).bindPopup(p.href ? `<a href="${esc(p.href)}">${esc(p.label)}</a>` : esc(p.label));
      if (pins.length === 1) map.setView([pins[0].lat, pins[0].lng], zoom);
      else map.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number])), { padding: [40, 40] });
    }).catch(() => undefined);
    return () => { gone = true; map?.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, zoom]);
  return <div ref={el} className="st-map" role="region" aria-label="Map" />;
}
