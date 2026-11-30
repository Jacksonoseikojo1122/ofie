// 2D floor plan drawn from the HouseModel as SVG, in metres. Works without
// WebGL, prints cleanly, and is the source of the downloadable plan.
import type { HouseModel, Opening, Room, Side, WallSeg } from "@/core/house";
import { isOutdoor, roofOutline } from "@/core/house";

const FILL: Record<string, string> = {
  living: "#f6ead2",
  kitchen: "#efe6d8",
  bed: "#e3ecf2",
  bath: "#dcefed",
  wc: "#dcefed",
  store: "#ece8e0",
  hall: "#f3f0ea",
  stair: "#f3f0ea",
  veranda: "url(#hatch)",
  breezeway: "url(#hatch)",
  court: "#e4ecd9",
  terrace: "#efe3cf",
};

type Props = { house: HouseModel; level?: 0 | 1; title?: string; dims?: boolean; compact?: boolean; id?: string };

const f1 = (x: number) => x.toFixed(2).replace(/0$/, "");

export function Plan({ house: h, level = 0, title, dims = true, compact = false, id }: Props) {
  const b = h.bounds;
  const ov = h.roof.overhang;
  const X0 = b.x0 - ov.W, X1 = b.x1 + ov.E;
  const Y0 = Math.min(b.y0 - ov.N, ...h.rooms.map((r) => r.y)), Y1 = Math.max(b.y1 + ov.S, ...h.rooms.map((r) => r.y + r.d));
  const m = dims ? 2.4 : 0.8;
  const showTank = !!h.tank && level === 0 && !compact;
  const tankR = showTank ? Math.sqrt(h.tank!.litres / 1000 / (Math.PI * 2)) : 0;
  const minX = Math.min(X0, showTank ? h.tank!.x - tankR : X0) - m;
  const minY = Math.min(Y0, showTank ? h.tank!.y - tankR - 0.4 : Y0) - m - (title ? 0.9 : 0);
  const maxX = Math.max(X1, showTank ? h.tank!.x + tankR : X1) + m;
  const maxY = Math.max(Y1, showTank ? h.tank!.y + tankR + 0.4 : Y1) + m;
  const W = maxX - minX, H = maxY - minY;
  const rooms = h.rooms.filter((r) => r.level === level);
  const walls = h.walls.filter((w) => w.level === level);
  const interior = h.interior.filter((w) => w.level === level);
  const ops = h.openings.filter((o) => o.level === level);
  const fs = compact ? 0.42 : 0.34;
  const t = h.wall.thickness, tp = h.partition.thickness;

  // North arrow: true north in plan coordinates is local -y turned by -rotation.
  const northAngle = -h.rotation;

  return (
    <svg id={id} viewBox={`${minX} ${minY} ${W} ${H}`} role="img" aria-label={`Floor plan${title ? `, ${title}` : ""}`} xmlns="http://www.w3.org/2000/svg" style={{ fontFamily: "system-ui, sans-serif" }}>
      <defs>
        <pattern id="hatch" width="0.4" height="0.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="0.4" height="0.4" fill="#faf6ee" />
          <line x1="0" y1="0" x2="0" y2="0.4" stroke="#d8cdb8" strokeWidth="0.05" />
        </pattern>
      </defs>
      <rect x={minX} y={minY} width={W} height={H} fill="#fff" />
      {title && (
        <text x={minX + 0.4} y={minY + 0.8} fontSize={0.5} fontWeight={700} fill="#222">
          {title}
        </text>
      )}
      {/* Roof edge */}
      {level === h.levels - 1 && (h.roof.form !== "flat" || h.roof.overhang.N > 0.3) && <polygon points={roofOutline(h).map((p) => p.join(",")).join(" ")} fill="none" stroke="#999" strokeWidth={0.04} strokeDasharray="0.25 0.15" />}
      {level === h.levels - 1 && h.roof.form === "butterfly" && <line x1={X0} y1={(b.y0 + b.y1) / 2} x2={X1} y2={(b.y0 + b.y1) / 2} stroke="#999" strokeWidth={0.03} strokeDasharray="0.1 0.1" />}
      {/* Rooms */}
      {rooms.map((r) => (
        <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.d} fill={FILL[r.kind] ?? "#f4f1ea"} />
      ))}
      {/* Stair treads */}
      {rooms
        .filter((r) => r.kind === "stair")
        .map((r) => (
          <g key={`st${r.id}`} stroke="#b9b0a0" strokeWidth={0.025}>
            {Array.from({ length: 13 }, (_, i) => (
              <line key={i} x1={r.x + 0.15 + (i * (r.w - 0.3)) / 13} y1={r.y + r.d - 1.05} x2={r.x + 0.15 + (i * (r.w - 0.3)) / 13} y2={r.y + r.d - 0.05} />
            ))}
          </g>
        ))}
      {/* Interior walls */}
      {interior.map((w) => {
        const gaps = ops.filter((o) => o.wall === w.id).map((o) => [o.at - o.width / 2, o.at + o.width / 2] as [number, number]);
        return pieces(w.a0, w.a1, gaps).map(([a, c], i) => (w.axis === "x" ? <rect key={`${w.id}-${i}`} x={a} y={w.c - tp / 2} width={c - a} height={tp} fill="#555" /> : <rect key={`${w.id}-${i}`} x={w.c - tp / 2} y={a} width={tp} height={c - a} fill="#555" />));
      })}
      {/* Exterior walls */}
      {walls.map((w) => {
        const gaps = ops.filter((o) => o.wall === w.id && o.kind !== "vent").map((o) => [o.at - o.width / 2, o.at + o.width / 2] as [number, number]);
        const ext = t / 2;
        return pieces(w.a0 - ext, w.a1 + ext, gaps).map(([a, c], i) => (w.side === "N" || w.side === "S" ? <rect key={`${w.id}-${i}`} x={a} y={w.c - t / 2} width={c - a} height={t} fill="#222" /> : <rect key={`${w.id}-${i}`} x={w.c - t / 2} y={a} width={t} height={c - a} fill="#222" />));
      })}
      {/* Openings */}
      {ops.map((o) => (
        <OpeningMark key={o.id} o={o} h={h} walls={walls} />
      ))}
      {/* Pool */}
      {h.pool && level === 0 && <rect x={h.pool.x} y={h.pool.y} width={h.pool.w} height={h.pool.d} fill="#cfe6ec" stroke="#5a9fb0" strokeWidth={0.04} />}
      {/* Sun screens */}
      {walls
        .filter((w) => h.screens.includes(w.side) && !w.facesRoom)
        .map((w) => {
          const off = (w.side === "N" || w.side === "W" ? -1 : 1) * (t / 2 + 0.4);
          return w.side === "N" || w.side === "S" ? (
            <line key={`scr${w.id}`} x1={w.a0 - 0.15} y1={w.c + off} x2={w.a1 + 0.15} y2={w.c + off} stroke="#b07a5a" strokeWidth={0.06} strokeDasharray="0.06 0.06" />
          ) : (
            <line key={`scr${w.id}`} x1={w.c + off} y1={w.a0 - 0.15} x2={w.c + off} y2={w.a1 + 0.15} stroke="#b07a5a" strokeWidth={0.06} strokeDasharray="0.06 0.06" />
          );
        })}
      {/* Pilotis */}
      {level === 0 &&
        h.floor.type === "piers" &&
        (() => {
          const nx = Math.ceil((b.x1 - b.x0) / 3), ny = Math.ceil((b.y1 - b.y0) / 3);
          const out = [];
          for (let i = 0; i <= nx; i++)
            for (let j = 0; j <= ny; j++) out.push(<circle key={`p${i}-${j}`} cx={b.x0 + 0.3 + ((b.x1 - b.x0 - 0.6) * i) / nx} cy={b.y0 + 0.3 + ((b.y1 - b.y0 - 0.6) * j) / ny} r={0.13} fill="none" stroke="#777" strokeWidth={0.03} />);
          return out;
        })()}
      {/* Veranda posts */}
      {level === 0 &&
        rooms
          .filter((r) => r.kind === "veranda")
          .flatMap((r) => postsFor(r, h).map(([x, y], i) => <rect key={`${r.id}p${i}`} x={x - 0.1} y={y - 0.1} width={0.2} height={0.2} fill="#555" />))}
      {/* Labels */}
      {rooms.map((r) => {
        const showArea = !isOutdoor(r) || r.kind === "veranda";
        const small = r.w < 1.9 || r.d < 1.9;
        const vertical = r.w < 1.5 && r.d > r.w;
        const cx = r.x + r.w / 2, cy = r.y + r.d / 2;
        return (
          <g key={`l${r.id}`} transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined}>
            <text x={cx} y={cy - (showArea ? fs * 0.2 : -fs * 0.3)} fontSize={small ? fs * 0.8 : fs} textAnchor="middle" fill="#222" fontWeight={600}>
              {r.name}
            </text>
            {showArea && (
              <text x={cx} y={cy + fs * 1.0} fontSize={fs * 0.82} textAnchor="middle" fill="#555">
                {(r.w * r.d).toFixed(1)} m²
              </text>
            )}
          </g>
        );
      })}
      {/* Tank */}
      {showTank && h.tank && (
        <g>
          <circle cx={h.tank.x} cy={h.tank.y + (h.roof.lowSide === "N" ? -tankR + 0.4 : tankR - 0.4)} r={tankR} fill="#e6f0ea" stroke="#2f6b55" strokeWidth={0.05} />
          <text x={h.tank.x} y={h.tank.y + (h.roof.lowSide === "N" ? -tankR + 0.4 : tankR - 0.4) + 0.12} fontSize={fs * 0.75} textAnchor="middle" fill="#2f6b55">
            {(h.tank.litres / 1000).toFixed(0)} m³ tank
          </text>
        </g>
      )}
      {/* Dimensions */}
      {dims && <Dimensions h={h} rooms={rooms} />}
      {/* North arrow and scale */}
      <g transform={`translate(${maxX - 1.1} ${minY + (title ? 2.0 : 1.2)}) rotate(${northAngle})`}>
        <path d="M0 -0.7 L0.32 0.45 L0 0.25 L-0.32 0.45 Z" fill="#b3412f" />
        <text x={0} y={-0.85} fontSize={0.42} textAnchor="middle" fill="#b3412f" fontWeight={700}>
          N
        </text>
      </g>
      <g transform={`translate(${minX + 0.4} ${maxY - 0.5})`}>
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

function pieces(a0: number, a1: number, gaps: [number, number][]) {
  const out: [number, number][] = [];
  let cur = a0;
  for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (g0 > cur) out.push([cur, g0]);
    cur = Math.max(cur, g1);
  }
  if (cur < a1) out.push([cur, a1]);
  return out;
}

function OpeningMark({ o, h, walls }: { o: Opening; h: HouseModel; walls: WallSeg[] }) {
  const ext = walls.find((w) => w.id === o.wall);
  const iw = h.interior.find((w) => w.id === o.wall);
  const horiz = ext ? ext.side === "N" || ext.side === "S" : iw?.axis === "x";
  const c = ext ? ext.c : iw!.c;
  const t = ext ? h.wall.thickness : h.partition.thickness;
  const a0 = o.at - o.width / 2, a1 = o.at + o.width / 2;
  const L = (x0: number, y0: number, x1: number, y1: number, k: string, w = 0.03, dash?: string) => <line key={k} x1={x0} y1={y0} x2={x1} y2={y1} stroke="#333" strokeWidth={w} strokeDasharray={dash} />;
  if (o.kind === "vent") {
    const off = t / 2 + 0.12;
    const s: Side = ext!.side;
    const sign = s === "N" || s === "W" ? -1 : 1;
    return horiz ? L(a0, c + sign * off, a1, c + sign * off, o.id, 0.04, "0.12 0.08") : L(c + sign * off, a0, c + sign * off, a1, o.id, 0.04, "0.12 0.08");
  }
  if (o.kind === "door" || o.kind === "glazedDoor") {
    // Door swing: a quarter arc into the room it belongs to.
    const room = h.rooms.find((r) => r.id === o.room)!;
    const inward = horiz ? (room.y + room.d / 2 > c ? 1 : -1) : room.x + room.w / 2 > c ? 1 : -1;
    const w = o.kind === "glazedDoor" ? o.width / 2 : o.width;
    const leaves = o.kind === "glazedDoor" ? [a0, a1] : [a0];
    return (
      <g key={o.id}>
        {leaves.map((hinge, i) => {
          const dir = i === 0 ? 1 : -1;
          if (horiz) {
            const x = hinge, y = c + (inward * t) / 2;
            return <path key={i} d={`M${x} ${y} L${x} ${y + inward * w} A${w} ${w} 0 0 ${inward * dir > 0 ? 0 : 1} ${x + dir * w} ${y}`} fill="none" stroke="#777" strokeWidth={0.025} />;
          }
          const x = c + (inward * t) / 2, y = hinge;
          return <path key={i} d={`M${x} ${y} L${x + inward * w} ${y} A${w} ${w} 0 0 ${inward * dir > 0 ? 1 : 0} ${x} ${y + dir * w}`} fill="none" stroke="#777" strokeWidth={0.025} />;
        })}
      </g>
    );
  }
  // Window: three thin lines across the wall gap.
  const lines = [-t / 2, 0, t / 2];
  return (
    <g key={o.id}>
      {lines.map((d, i) => (horiz ? L(a0, c + d, a1, c + d, `${o.id}${i}`, i === 1 ? 0.035 : 0.02) : L(c + d, a0, c + d, a1, `${o.id}${i}`, i === 1 ? 0.035 : 0.02)))}
      {o.hood > 0 && ext && (horiz ? L(a0 - 0.15, c + (ext.side === "N" ? -1 : 1) * (t / 2 + o.hood), a1 + 0.15, c + (ext.side === "N" ? -1 : 1) * (t / 2 + o.hood), `${o.id}h`, 0.02, "0.1 0.06") : L(c + (ext.side === "W" ? -1 : 1) * (t / 2 + o.hood), a0 - 0.15, c + (ext.side === "W" ? -1 : 1) * (t / 2 + o.hood), a1 + 0.15, `${o.id}h`, 0.02, "0.1 0.06"))}
    </g>
  );
}

function postsFor(v: Room, h: HouseModel): [number, number][] {
  const enclosed = h.rooms.filter((r) => !isOutdoor(r) && r.level === 0);
  const pts: [number, number][] = [];
  const edges: { side: Side; c: number; a0: number; a1: number }[] = [
    { side: "N", c: v.y, a0: v.x, a1: v.x + v.w },
    { side: "S", c: v.y + v.d, a0: v.x, a1: v.x + v.w },
    { side: "W", c: v.x, a0: v.y, a1: v.y + v.d },
    { side: "E", c: v.x + v.w, a0: v.y, a1: v.y + v.d },
  ];
  for (const e of edges) {
    const touch = h.rooms.some((r) => {
      if (r === v || r.level !== 0 || r.kind === "court") return false;
      const opp = e.side === "N" ? r.y + r.d : e.side === "S" ? r.y : e.side === "W" ? r.x + r.w : r.x;
      const [r0, r1] = e.side === "N" || e.side === "S" ? [r.x, r.x + r.w] : [r.y, r.y + r.d];
      return Math.abs(opp - e.c) < 1e-3 && Math.min(e.a1, r1) - Math.max(e.a0, r0) > 0.5 && (enclosed.includes(r) || isOutdoor(r));
    });
    if (touch) continue;
    const n = Math.max(1, Math.ceil((e.a1 - e.a0) / 3));
    for (let i = 0; i <= n; i++) {
      const a = e.a0 + ((e.a1 - e.a0) * i) / n;
      pts.push(e.side === "N" || e.side === "S" ? [a, e.c] : [e.c, a]);
    }
  }
  return pts;
}

function Dimensions({ h, rooms }: { h: HouseModel; rooms: Room[] }) {
  const b = h.bounds;
  const ov = h.roof.overhang;
  // Put the chain on the side away from the rain tank.
  const tankNorth = !!h.tank && h.roof.lowSide === "N";
  const yTop = tankNorth ? b.y1 + ov.S + 0.9 : b.y0 - ov.N - 0.9;
  const out = tankNorth ? 1 : -1;
  const xLeft = b.x0 - ov.W - 0.9;
  const uniq = (a: number[]) => Array.from(new Set(a.map((v) => Math.round(v * 100) / 100))).sort((p, q) => p - q);
  const edgeY = tankNorth ? b.y1 : b.y0;
  const xs = uniq(rooms.filter((r) => r.kind !== "court").flatMap((r) => (Math.abs((tankNorth ? r.y + r.d : r.y) - edgeY) < 1e-3 ? [r.x, r.x + r.w] : [])));
  const ys = uniq(rooms.filter((r) => r.kind !== "court").flatMap((r) => (Math.abs(r.x - b.x0) < 1e-3 ? [r.y, r.y + r.d] : [])));
  const fs = 0.3;
  const tick = (x: number, y: number, k: string) => <line key={k} x1={x - 0.12} y1={y + 0.12} x2={x + 0.12} y2={y - 0.12} stroke="#333" strokeWidth={0.03} />;
  return (
    <g>
      {/* Chain along the top */}
      <line x1={xs[0]} y1={yTop} x2={xs[xs.length - 1]} y2={yTop} stroke="#333" strokeWidth={0.02} />
      {xs.map((x, i) => tick(x, yTop, `tx${i}`))}
      {xs.slice(1).map((x, i) => (
        <text key={`dx${i}`} x={(x + xs[i]) / 2} y={yTop + (out < 0 ? -0.12 : 0.38)} fontSize={fs} textAnchor="middle" fill="#333">
          {f1(x - xs[i])}
        </text>
      ))}
      {/* Overall along the top, further out */}
      <line x1={b.x0} y1={yTop + out * 0.7} x2={b.x1} y2={yTop + out * 0.7} stroke="#333" strokeWidth={0.02} />
      {tick(b.x0, yTop + out * 0.7, "o0")}
      {tick(b.x1, yTop + out * 0.7, "o1")}
      <text x={(b.x0 + b.x1) / 2} y={yTop + out * 0.7 + (out < 0 ? -0.12 : 0.38)} fontSize={fs} textAnchor="middle" fill="#333" fontWeight={700}>
        {f1(b.x1 - b.x0)} m
      </text>
      {/* Chain along the left */}
      <line x1={xLeft} y1={ys[0]} x2={xLeft} y2={ys[ys.length - 1]} stroke="#333" strokeWidth={0.02} />
      {ys.map((y, i) => tick(xLeft, y, `ty${i}`))}
      {ys.slice(1).map((y, i) => (
        <text key={`dy${i}`} x={xLeft - 0.12} y={(y + ys[i]) / 2} fontSize={fs} textAnchor="middle" fill="#333" transform={`rotate(-90 ${xLeft - 0.12} ${(y + ys[i]) / 2})`}>
          {f1(y - ys[i])}
        </text>
      ))}
      <line x1={xLeft - 0.7} y1={b.y0} x2={xLeft - 0.7} y2={b.y1} stroke="#333" strokeWidth={0.02} />
      {tick(xLeft - 0.7, b.y0, "o2")}
      {tick(xLeft - 0.7, b.y1, "o3")}
      <text x={xLeft - 0.82} y={(b.y0 + b.y1) / 2} fontSize={fs} textAnchor="middle" fill="#333" fontWeight={700} transform={`rotate(-90 ${xLeft - 0.82} ${(b.y0 + b.y1) / 2})`}>
        {f1(b.y1 - b.y0)} m
      </text>
    </g>
  );
}
