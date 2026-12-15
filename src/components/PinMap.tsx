"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A clean, light map with a pin that stays in the middle: drag the map under it to move it.
 * Draws map tiles itself (no map library), from MapTiler's modern "streets" style when NEXT_PUBLIC_MAPTILER_KEY is set,
 * otherwise OpenStreetMap's own tiles, softened to match TrustiHost. The credit OpenStreetMap's licence asks for stays,
 * small, in the corner.
 */
const KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY;
const TILE = 256;
const tileUrl = (z: number, x: number, y: number) => KEY
  ? `https://api.maptiler.com/maps/streets-v2/256/${z}/${x}/${y}@2x.png?key=${KEY}`
  : `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const toPx = (lat: number, lng: number, z: number) => {
  const n = TILE * 2 ** z, s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
};
const toLatLng = (x: number, y: number, z: number) => {
  const n = TILE * 2 ** z;
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI, lng: (x / n) * 360 - 180 };
};

export default function PinMap({ lat, lng, onMove, height = 380, label }: { lat: number; lng: number; onMove?: (p: { lat: number; lng: number }) => void; height?: number; label?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: height });
  const [z, setZ] = useState(17);
  const [center, setCenter] = useState({ lat, lng });
  const [drag, setDrag] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [moved, setMoved] = useState(false);
  useEffect(() => { setCenter({ lat, lng }); }, [lat, lng]);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const c = toPx(center.lat, center.lng, z);
  const left = c.x - size.w / 2, top = c.y - size.h / 2;
  const tiles: { k: string; x: number; y: number; src: string }[] = [];
  const max = 2 ** z;
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + size.w) / TILE); tx++)
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + size.h) / TILE); ty++) {
      if (ty < 0 || ty >= max) continue;
      const wx = ((tx % max) + max) % max;
      tiles.push({ k: `${z}/${tx}/${ty}`, x: tx * TILE - left, y: ty * TILE - top, src: tileUrl(z, wx, ty) });
    }

  const finish = useCallback((p: { lat: number; lng: number }) => { if (onMove) onMove({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }); }, [onMove]);
  const down = (e: React.PointerEvent) => { if (!onMove) return; (e.target as Element).setPointerCapture?.(e.pointerId); setDrag({ x: e.clientX, y: e.clientY, cx: c.x, cy: c.y }); };
  const move = (e: React.PointerEvent) => { if (!drag) return; setCenter(toLatLng(drag.cx - (e.clientX - drag.x), drag.cy - (e.clientY - drag.y), z)); };
  const up = () => { if (!drag) return; setDrag(null); setMoved(true); finish(center); };
  const zoom = (by: number) => setZ((v) => Math.max(5, Math.min(19, v + by)));

  return (
    <div className={`pmap${drag ? " dragging" : ""}${onMove ? " movable" : ""}${KEY ? "" : " osm"}`} ref={box} style={{ height }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="img" aria-label={label ?? "Map"}>
      <div className="pmap-tiles" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {tiles.map((t) => <img key={t.k} src={t.src} alt="" draggable={false} style={{ transform: `translate(${t.x}px, ${t.y}px)` }} />)}
      </div>
      <div className={`pmap-pin${drag ? " up" : ""}`} aria-hidden="true">
        <svg viewBox="0 0 40 52" width="40" height="52"><path d="M20 51s17-17.5 17-30A17 17 0 0 0 3 21c0 12.5 17 30 17 30z" fill="#432e7b" stroke="#fff" strokeWidth="3" /><circle cx="20" cy="20.5" r="6.5" fill="#fff" /></svg>
        <span className="pmap-shadow" />
      </div>
      {onMove && <span className="pmap-tip">{drag ? "Let go to place the pin" : moved ? "Pin moved ✓ Drag again to adjust" : "Drag the map to move the pin"}</span>}
      <div className="pmap-zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Zoom in" onClick={() => zoom(1)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(-1)}>−</button>
      </div>
      <span className="pmap-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" onPointerDown={(e) => e.stopPropagation()}>OpenStreetMap</a>{KEY ? <> · © <a href="https://www.maptiler.com/copyright/" target="_blank" rel="noreferrer" onPointerDown={(e) => e.stopPropagation()}>MapTiler</a></> : null}</span>
    </div>
  );
}
