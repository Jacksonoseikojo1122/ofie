// 2D floor plan from the HouseModel as SVG, in metres, north up. Curved walls
// are drawn as the same short straight runs the 3D and the thermal model use;
// curved forms are dimensioned by radius and chord.
import type { HouseModel, Opening, WallRun, InteriorWall } from "@/core/house";
import { isOutdoor } from "@/core/house";
import { shellOf } from "@/core/shell";
import { type Pt, centroid, slice, pointAlong, outward, dist, boundsOfPts, polylineLength } from "@/core/geom";

const FILL: Record<string, string> = {
  living: "#f6ead2",
  kitchen: "#efe6d8",
  bed: "#e3ecf2",
  bath: "#dcefed",
  wc: "#dcefed",
  store: "#ece8e0",
  hall: "#f3f0ea",
  stair: "#efebe2",
  veranda: "url(#hatch)",
  breezeway: "url(#hatch)",
  court: "#e4ecd9",
  terrace: "#efe3cf",
};

type Props = { house: HouseModel; level?: 0 | 1; title?: string; dims?: boolean; compact?: boolean; id?: string };

const pts = (p: Pt[]) => p.map((q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`).join(" ");

export function Plan({ house: h, level = 0, title, dims = true, compact = false, id }: Props) {
  const sh = shellOf(h);
  const rooms = h.rooms.filter((r) => r.level === level);
  const walls = h.walls.filter((w) => w.level === level);
  const interior = h.interior.filter((w) => w.level === level);
  const ops = h.openings.filter((o) => o.level === level);
  const showTank = !!h.tank && level === 0 && !compact;
  const tankR = showTank ? Math.sqrt(h.tank!.litres / 1000 / (Math.PI * 2)) : 0;
  const extra: Pt[] = showTank ? [[h.tank!.x - tankR, h.tank!.y - tankR], [h.tank!.x + tankR, h.tank!.y + tankR]] : [];
  const bb = boundsOfPts([...h.rooms.flatMap((r) => r.poly), ...sh.outline, ...extra]);
  const m = dims ? 2.6 : 0.8;
  const minX = bb.x0 - m, minY = bb.y0 - m - (title ? 0.9 : 0), W = bb.x1 - bb.x0 + 2 * m, Hh = bb.y1 - minY + m;
  const fs = compact ? 0.5 : 0.36;
  const t = h.wall.thickness, tp = h.partition.thickness;
  const top = level === h.levels - 1;

  return (
    <svg id={id} viewBox={`${minX} ${minY} ${W} ${Hh}`} role="img" aria-label={`Floor plan${title ? `, ${title}` : ""}`} xmlns="http://www.w3.org/2000/svg" style={{ fontFamily: "system-ui, sans-serif" }}>
      <defs>
        <pattern id="hatch" width="0.4" height="0.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="0.4" height="0.4" fill="#faf6ee" />
          <line x1="0" y1="0" x2="0" y2="0.4" stroke="#d8cdb8" strokeWidth="0.05" />
        </pattern>
      </defs>
      <rect x={minX} y={minY} width={W} height={Hh} fill="#fff" />
      {title && (
        <text x={minX + 0.4} y={minY + 0.8} fontSize={0.5} fontWeight={700} fill="#222">
          {title}
        </text>
      )}
      {top && <polygon points={pts(sh.outline)} fill="none" stroke="#999" strokeWidth={0.04} strokeDasharray="0.25 0.15" />}
      {rooms.map((r) => (
        <polygon key={r.id} points={pts(r.poly)} fill={FILL[r.kind] ?? "#f4f1ea"} stroke={isOutdoor(r) ? "#d8cdb8" : "none"} strokeWidth={0.02} />
      ))}
      {h.pool && level === 0 && <polygon points={pts(h.pool)} fill="#cfe6ec" stroke="#5a9fb0" strokeWidth={0.04} />}
      {/* Interior walls */}
      {interior.map((w) => (
        <WallLine key={w.id} w={w} ops={ops.filter((o) => o.wall === w.id)} thick={tp} colour="#555" />
      ))}
      {/* Outside walls */}
      {walls.map((w) => (
        <WallLine key={w.id} w={w} ops={ops.filter((o) => o.wall === w.id && o.kind !== "vent")} thick={t} colour="#222" />
      ))}
      {ops.map((o) => (
        <OpeningMark key={o.id} o={o} h={h} />
      ))}
      {/* Sun screens: dash density shows how closed each one is */}
      {h.screens.map((s) => {
        const w = walls.find((x) => x.id === s.wall);
        if (!w) return null;
        const line = offsetLine(w.pts, t / 2 + 0.4);
        const dash = 0.05 + s.openness * 0.12;
        return <polyline key={`s${s.wall}`} points={pts(line)} fill="none" stroke="#b07a5a" strokeWidth={0.07} strokeDasharray={`${(0.2 - dash).toFixed(2)} ${dash.toFixed(2)}`} />;
      })}
      {/* Pilotis */}
      {level === 0 && h.floor.type === "piers" && <Pilotis h={h} />}
      {/* Labels */}
      {rooms.map((r) => {
        const c = centroid(r.poly);
        const showArea = !isOutdoor(r) || r.kind === "veranda";
        const small = r.area < 6;
        return (
          <g key={`l${r.id}`}>
            <text x={c[0]} y={c[1] - (showArea ? fs * 0.2 : -fs * 0.3)} fontSize={small ? fs * 0.75 : fs} textAnchor="middle" fill="#222" fontWeight={600}>
              {r.name}
            </text>
            {showArea && (
              <text x={c[0]} y={c[1] + fs} fontSize={fs * 0.8} textAnchor="middle" fill="#555">
                {r.area.toFixed(1)} m²
              </text>
            )}
          </g>
        );
      })}
      {showTank && (
        <g>
          <circle cx={h.tank!.x} cy={h.tank!.y} r={tankR} fill="#e6f0ea" stroke="#2f6b55" strokeWidth={0.05} />
          <text x={h.tank!.x} y={h.tank!.y + 0.12} fontSize={fs * 0.75} textAnchor="middle" fill="#2f6b55">
            {(h.tank!.litres / 1000).toFixed(0)} m³ tank
          </text>
        </g>
      )}
      {dims && <Dimensions h={h} level={level} />}
      <g transform={`translate(${bb.x1 + m - 1.1} ${minY + (title ? 2.0 : 1.2)})`}>
        <path d="M0 -0.7 L0.32 0.45 L0 0.25 L-0.32 0.45 Z" fill="#b3412f" />
        <text x={0} y={-0.85} fontSize={0.42} textAnchor="middle" fill="#b3412f" fontWeight={700}>
          N
        </text>
      </g>
      <g transform={`translate(${minX + 0.4} ${minY + Hh - 0.5})`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={i} y={0} width={1} height={0.12} fill={i % 2 ? "#fff" : "#333"} stroke="#333" strokeWidth={0.02} />
        ))}
        <text x={0} y={-0.12} fontSize={0.28} fill="#333">
          0
        </text>
        <text x={5} y={-0.12} fontSize={0.28} fill="#333" textAnchor="end">
          5 m
        </text>
      </g>
    </svg>
  );
}

function pieces(L: number, gaps: [number, number][]) {
  const out: [number, number][] = [];
  let cur = 0;
  for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (g0 > cur) out.push([cur, g0]);
    cur = Math.max(cur, g1);
  }
  if (cur < L) out.push([cur, L]);
  return out;
}

function WallLine({ w, ops, thick, colour }: { w: WallRun | InteriorWall; ops: Opening[]; thick: number; colour: string }) {
  const gaps = ops.map((o) => [o.at - o.width / 2, o.at + o.width / 2] as [number, number]);
  return (
    <g>
      {pieces(w.length, gaps).map(([a, b], i) => (
        <polyline key={i} points={pts(slice(w.pts, a, b))} fill="none" stroke={colour} strokeWidth={thick} strokeLinecap="square" strokeLinejoin="round" />
      ))}
    </g>
  );
}

function OpeningMark({ o, h }: { o: Opening; h: HouseModel }) {
  const run = h.walls.find((w) => w.id === o.wall);
  const iw = h.interior.find((w) => w.id === o.wall);
  const line = run ?? iw;
  if (!line) return null;
  const t = run ? h.wall.thickness : h.partition.thickness;
  const seg = slice(line.pts, o.at - o.width / 2, o.at + o.width / 2);
  if (o.kind === "vent") {
    const n = normalAt(line.pts, o.at);
    const off = seg.map((p) => [p[0] + n[0] * (t / 2 + 0.12), p[1] + n[1] * (t / 2 + 0.12)] as Pt);
    return <polyline points={pts(off)} fill="none" stroke="#333" strokeWidth={0.04} strokeDasharray="0.12 0.08" />;
  }
  if (o.kind === "door" || o.kind === "glazedDoor") {
    const room = h.rooms.find((r) => r.id === o.room)!;
    const c = centroid(room.poly);
    const hinge = seg[0], end = seg[seg.length - 1];
    let n = normalAt(line.pts, o.at);
    const mid = pointAlong(line.pts, o.at);
    if ((c[0] - mid[0]) * n[0] + (c[1] - mid[1]) * n[1] < 0) n = [-n[0], -n[1]];
    const wdt = o.kind === "glazedDoor" ? Math.min(o.width / 2, 1.2) : o.width;
    const tip: Pt = [hinge[0] + n[0] * wdt, hinge[1] + n[1] * wdt];
    return (
      <g>
        {o.kind === "glazedDoor" && <polyline points={pts(seg)} fill="none" stroke="#7aa7b8" strokeWidth={t * 0.5} />}
        <path d={`M${hinge[0]} ${hinge[1]} L${tip[0]} ${tip[1]} A${wdt} ${wdt} 0 0 ${sweep(hinge, tip, end)} ${hinge[0] + ((end[0] - hinge[0]) * wdt) / (dist(hinge, end) || 1)} ${hinge[1] + ((end[1] - hinge[1]) * wdt) / (dist(hinge, end) || 1)}`} fill="none" stroke="#777" strokeWidth={0.025} />
      </g>
    );
  }
  return (
    <g>
      <polyline points={pts(seg)} fill="none" stroke="#cfe3ea" strokeWidth={t} />
      <polyline points={pts(seg)} fill="none" stroke="#333" strokeWidth={0.035} />
      {o.hood > 0 && <polyline points={pts(offsetLine(seg, t / 2 + o.hood))} fill="none" stroke="#333" strokeWidth={0.02} strokeDasharray="0.1 0.06" />}
    </g>
  );
}

function sweep(h: Pt, tip: Pt, end: Pt) {
  const cross = (tip[0] - h[0]) * (end[1] - h[1]) - (tip[1] - h[1]) * (end[0] - h[0]);
  return cross > 0 ? 1 : 0;
}

function normalAt(line: Pt[], s: number): Pt {
  let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const l = dist(line[i - 1], line[i]);
    if (acc + l >= s - 1e-6) return outward(line[i - 1], line[i]);
    acc += l;
  }
  return outward(line[line.length - 2], line[line.length - 1]);
}

function offsetLine(line: Pt[], d: number): Pt[] {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const n = outward(a, b);
    return [p[0] + n[0] * d, p[1] + n[1] * d] as Pt;
  });
}

function Pilotis({ h }: { h: HouseModel }) {
  const foot = h.rooms.filter((r) => r.level === 0 && r.kind !== "court" && r.kind !== "terrace");
  const fb = boundsOfPts(foot.flatMap((r) => r.poly));
  const out = [];
  for (let x = fb.x0 + 0.6; x <= fb.x1 - 0.3; x += 3)
    for (let y = fb.y0 + 0.6; y <= fb.y1 - 0.3; y += 3) {
      const p: Pt = [x, y];
      if (!foot.some((r) => insidePoly(p, r.poly))) continue;
      out.push(<circle key={`${x}-${y}`} cx={x} cy={y} r={0.14} fill="none" stroke="#777" strokeWidth={0.03} />);
    }
  return <>{out}</>;
}

function insidePoly(p: Pt, poly: Pt[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function Dimensions({ h, level }: { h: HouseModel; level: 0 | 1 }) {
  const rooms = h.rooms.filter((r) => r.level === level && r.kind !== "court" && r.kind !== "terrace");
  const b = boundsOfPts(rooms.flatMap((r) => r.poly));
  const fs = 0.3;
  const y = b.y0 - 1.4, x = b.x0 - 1.4;
  const tick = (px: number, py: number, k: string) => <line key={k} x1={px - 0.12} y1={py + 0.12} x2={px + 0.12} y2={py - 0.12} stroke="#333" strokeWidth={0.03} />;
  const f = h.form;
  const spineMid = pointAlong(f.spine, polylineLength(f.spine) / 2);
  const chord = dist(f.spine[0], f.spine[f.spine.length - 1]);
  return (
    <g>
      <line x1={b.x0} y1={y} x2={b.x1} y2={y} stroke="#333" strokeWidth={0.02} />
      {tick(b.x0, y, "a")}
      {tick(b.x1, y, "b")}
      <text x={(b.x0 + b.x1) / 2} y={y - 0.12} fontSize={fs} textAnchor="middle" fill="#333" fontWeight={700}>
        {(b.x1 - b.x0).toFixed(2)} m overall
      </text>
      <line x1={x} y1={b.y0} x2={x} y2={b.y1} stroke="#333" strokeWidth={0.02} />
      {tick(x, b.y0, "c")}
      {tick(x, b.y1, "d")}
      <text x={x - 0.12} y={(b.y0 + b.y1) / 2} fontSize={fs} textAnchor="middle" fill="#333" fontWeight={700} transform={`rotate(-90 ${x - 0.12} ${(b.y0 + b.y1) / 2})`}>
        {(b.y1 - b.y0).toFixed(2)} m overall
      </text>
      {f.radius && (
        <text x={spineMid[0]} y={spineMid[1] + 0.15} fontSize={fs * 0.9} textAnchor="middle" fill="#8a4a2a">
          spine R {f.radius.toFixed(1)} m, chord {chord.toFixed(1)} m
        </text>
      )}
      {f.closed && (
        <text x={spineMid[0]} y={spineMid[1] - 0.3} fontSize={fs * 0.9} textAnchor="middle" fill="#8a4a2a">
          oval {(boundsOfPts(f.spine).x1 - boundsOfPts(f.spine).x0).toFixed(1)} x {(boundsOfPts(f.spine).y1 - boundsOfPts(f.spine).y0).toFixed(1)} m
        </text>
      )}
    </g>
  );
}
