"use client";
// A very small slippy map for picking a point: OpenStreetMap raster tiles,
// drag to pan, buttons or +/- keys to zoom, click or Enter to choose.
// Tiles come from tile.openstreetmap.org under the OSM tile usage policy
// (light use, attribution shown). A self-hosted tile set is planned for
// launch (docs/data.md).
import { useCallback, useEffect, useRef, useState } from "react";

const TILE = 256;
const lon2x = (lon: number, z: number) => ((lon + 180) / 360) * TILE * 2 ** z;
const lat2y = (lat: number, z: number) => {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z;
};
const x2lon = (x: number, z: number) => (x / (TILE * 2 ** z)) * 360 - 180;
const y2lat = (y: number, z: number) => {
  const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};

export default function MapPicker({ lat, lon, onPick }: { lat: number; lon: number; onPick: (lat: number, lon: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [z, setZ] = useState(4);
  const [c, setC] = useState({ x: lon2x(lon, 4), y: lat2y(lat, 4) });
  const [size, setSize] = useState({ w: 320, h: 300 });
  const [pin, setPin] = useState({ lat, lon });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const zoom = useCallback(
    (dz: number) => {
      const nz = Math.max(2, Math.min(16, z + dz));
      const k = 2 ** (nz - z);
      setC((p) => ({ x: p.x * k, y: p.y * k }));
      setZ(nz);
    },
    [z],
  );

  const tiles: { key: string; src: string; left: number; top: number }[] = [];
  const n = 2 ** z;
  const x0 = c.x - size.w / 2, y0 = c.y - size.h / 2;
  for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + size.w) / TILE); tx++) {
    for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + size.h) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      const wx = ((tx % n) + n) % n;
      tiles.push({ key: `${z}/${tx}/${ty}`, src: `https://tile.openstreetmap.org/${z}/${wx}/${ty}.png`, left: tx * TILE - x0, top: ty * TILE - y0 });
    }
  }
  const pinX = lon2x(pin.lon, z) - x0, pinY = lat2y(pin.lat, z) - y0;

  const choose = (px: number, py: number) => {
    const la = y2lat(y0 + py, z), lo = ((x2lon(x0 + px, z) + 540) % 360) - 180;
    setPin({ lat: la, lon: lo });
    onPick(la, lo);
  };

  return (
    <div>
      <div
        ref={box}
        className="map"
        tabIndex={0}
        role="application"
        aria-label="Map. Drag to move, plus and minus to zoom, arrow keys to pan, Enter to choose the centre."
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
          if (d.moved) setC({ x: d.cx - dx, y: d.cy - dy });
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved && box.current) {
            const r = box.current.getBoundingClientRect();
            choose(e.clientX - r.left, e.clientY - r.top);
          }
        }}
        onWheel={(e) => {
          e.preventDefault();
          zoom(e.deltaY < 0 ? 1 : -1);
        }}
        onKeyDown={(e) => {
          const step = 80;
          if (e.key === "+" || e.key === "=") zoom(1);
          else if (e.key === "-") zoom(-1);
          else if (e.key === "ArrowLeft") setC((p) => ({ ...p, x: p.x - step }));
          else if (e.key === "ArrowRight") setC((p) => ({ ...p, x: p.x + step }));
          else if (e.key === "ArrowUp") setC((p) => ({ ...p, y: p.y - step }));
          else if (e.key === "ArrowDown") setC((p) => ({ ...p, y: p.y + step }));
          else if (e.key === "Enter") choose(size.w / 2, size.h / 2);
          else return;
          e.preventDefault();
        }}
      >
        {tiles.map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={t.key} src={t.src} alt="" draggable={false} style={{ left: t.left, top: t.top }} loading="lazy" />
        ))}
        <span className="pin" style={{ left: pinX, top: pinY }} />
        <div className="zoom" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          <button type="button" className="btn small" onClick={() => zoom(1)} aria-label="Zoom in">
            +
          </button>
          <button type="button" className="btn small" onClick={() => zoom(-1)} aria-label="Zoom out">
            −
          </button>
        </div>
        <div className="attr">
          ©{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap
          </a>{" "}
          contributors
        </div>
      </div>
      <p className="small muted" style={{ marginTop: 6 }}>
        Tap or click the map to choose a place. Ofie looks up the climate for an area about 11 km across.
      </p>
    </div>
  );
}
