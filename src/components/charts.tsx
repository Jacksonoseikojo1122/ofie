// Small SVG charts. Each chart has a table alternative behind a "Show as
// table" toggle, for screen readers and for people who prefer numbers.
import type { Diagnosis } from "@/core/diagnose";
import { GIVONI_LABELS, GIVONI_ZONES, SECTORS } from "@/core/diagnose";
import { MONTHS } from "@/core/climate";

const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

export function MonthlyClimate({ d, ranges }: { d: Diagnosis; ranges?: { tMeanP10: number[]; tMeanP90: number[] } }) {
  const W = 340, H = 170, L = 30, R = 30, T = 10, B = 22;
  const tmin = Math.floor(Math.min(...d.months.map((m) => m.tMinMean)) / 5) * 5 - 0;
  const tmax = Math.ceil(Math.max(...d.months.map((m) => m.tMaxMean)) / 5) * 5;
  const rmax = Math.max(50, Math.ceil(Math.max(...d.months.map((m) => m.rain)) / 100) * 100);
  const x = (i: number) => L + ((i + 0.5) * (W - L - R)) / 12;
  const y = (t: number) => T + ((tmax - t) * (H - T - B)) / (tmax - tmin || 1);
  const yr = (r: number) => H - B - (r * (H - T - B)) / rmax;
  const bw = ((W - L - R) / 12) * 0.55;
  const band = d.months.map((m, i) => `${x(i)},${y(m.tMaxMean)}`).join(" ") + " " + [...d.months].reverse().map((m, j) => `${x(11 - j)},${y(m.tMinMean)}`).join(" ");
  const ticks: number[] = [];
  for (let t = tmin; t <= tmax; t += 5) ticks.push(t);
  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monthly temperature and rainfall">
        {ticks.map((t) => (
          <g key={t}>
            <line className="axis" x1={L} x2={W - R} y1={y(t)} y2={y(t)} strokeWidth={0.6} />
            <text x={L - 4} y={y(t) + 3} textAnchor="end">
              {t}°
            </text>
          </g>
        ))}
        {d.months.map((m, i) => (
          <rect key={i} x={x(i) - bw / 2} y={yr(m.rain)} width={bw} height={H - B - yr(m.rain)} fill="var(--c-cool)" opacity={0.55} />
        ))}
        <polygon points={band} fill="var(--c-warm)" opacity={0.35} />
        {ranges && ranges.tMeanP90.some((v) => v !== 0) && (
          <polyline points={ranges.tMeanP90.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke="var(--c-hot)" strokeDasharray="2 2" strokeWidth={1} />
        )}
        <polyline points={d.months.map((m, i) => `${x(i)},${y(m.tMean)}`).join(" ")} fill="none" stroke="var(--c-hot)" strokeWidth={2} />
        {d.months.map((_, i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor="middle">
            {MONTHS[i][0]}
          </text>
        ))}
        <text x={W - R + 4} y={yr(rmax) + 8}>
          {rmax}
        </text>
        <text x={W - R + 4} y={yr(rmax) + 18}>
          mm
        </text>
      </svg>
      <figcaption className="legend">
        <span>
          <i style={{ background: "var(--c-hot)" }} />
          mean temperature
        </span>
        <span>
          <i style={{ background: "var(--c-warm)", opacity: 0.5 }} />
          average daily low to high
        </span>
        <span>
          <i style={{ background: "var(--c-cool)" }} />
          rain
        </span>
        {ranges && ranges.tMeanP90.some((v) => v !== 0) && <span>dashed: a warm year (90th percentile)</span>}
      </figcaption>
      <details>
        <summary className="small">Show as table</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">Low °C</th>
                <th className="num">Mean °C</th>
                <th className="num">High °C</th>
                <th className="num">RH %</th>
                <th className="num">Rain mm</th>
                <th className="num">Sun kWh/m²/day</th>
              </tr>
            </thead>
            <tbody>
              {d.months.map((m, i) => (
                <tr key={i}>
                  <td>{MONTHS[i]}</td>
                  <td className="num">{r1(m.tMinMean)}</td>
                  <td className="num">{r1(m.tMean)}</td>
                  <td className="num">{r1(m.tMaxMean)}</td>
                  <td className="num">{Math.round(m.rhMean)}</td>
                  <td className="num">{Math.round(m.rain)}</td>
                  <td className="num">{r1(m.ghiDay)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export function WindRose({ rose, label }: { rose: Diagnosis["roseHot"]; label: string }) {
  const S = 150, c = S / 2, R = S / 2 - 16;
  const max = Math.max(0.01, ...rose.share);
  const pts = rose.share.map((s, i) => {
    const a = ((i * 45 - 90) * Math.PI) / 180;
    const r = (s / max) * R;
    return [c + Math.cos(a) * r, c + Math.sin(a) * r];
  });
  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${S} ${S}`} role="img" aria-label={`${label}: wind mostly from the ${SECTORS[rose.prevailing / 45]}`} style={{ maxWidth: 200 }}>
        {[0.33, 0.66, 1].map((k) => (
          <circle key={k} cx={c} cy={c} r={R * k} fill="none" className="axis" stroke="var(--rule)" />
        ))}
        {SECTORS.map((s, i) => {
          const a = ((i * 45 - 90) * Math.PI) / 180;
          return (
            <text key={s} x={c + Math.cos(a) * (R + 9)} y={c + Math.sin(a) * (R + 9) + 3} textAnchor="middle">
              {s}
            </text>
          );
        })}
        {pts.map(([x, y], i) => {
          const a1 = ((i * 45 - 90 - 18) * Math.PI) / 180, a2 = ((i * 45 - 90 + 18) * Math.PI) / 180;
          const r = Math.hypot(x - c, y - c);
          return <path key={i} d={`M${c} ${c} L${c + Math.cos(a1) * r} ${c + Math.sin(a1) * r} A${r} ${r} 0 0 1 ${c + Math.cos(a2) * r} ${c + Math.sin(a2) * r} Z`} fill="var(--accent)" opacity={0.75} />;
        })}
      </svg>
      <figcaption className="small muted">{label}. Petals show where the wind comes from.</figcaption>
      <details>
        <summary className="small">Show as table</summary>
        <table>
          <thead>
            <tr>
              <th>From</th>
              <th className="num">Share of hours</th>
              <th className="num">Mean speed m/s</th>
            </tr>
          </thead>
          <tbody>
            {SECTORS.map((s, i) => (
              <tr key={s}>
                <td>{s}</td>
                <td className="num">{Math.round(rose.share[i] * 100)} %</td>
                <td className="num">{r1(rose.speed[i])}</td>
              </tr>
            ))}
            <tr>
              <td>Calm</td>
              <td className="num">{Math.round(rose.calm * 100)} %</td>
              <td />
            </tr>
          </tbody>
        </table>
      </details>
    </figure>
  );
}

const GIVONI_COLOUR: Record<string, string> = {
  comfort: "var(--c-ok)",
  ventilation: "var(--c-warm)",
  mass: "var(--c-warm)",
  massNight: "var(--c-warm)",
  evaporative: "var(--c-warm)",
  cooling: "var(--c-hot)",
  internalGains: "var(--c-cool)",
  passiveSolar: "var(--c-cool)",
  heating: "var(--c-cold)",
};

export function GivoniBars({ d }: { d: Diagnosis }) {
  return (
    <div className="bars" role="list" aria-label="Share of hours by design strategy (Givoni chart)">
      {GIVONI_ZONES.filter((z) => d.givoni.share[z] >= 0.005).map((z) => (
        <div className="bar" role="listitem" key={z}>
          <span>{GIVONI_LABELS[z]}</span>
          <span className="track" aria-hidden="true">
            <span className="fill" style={{ display: "block", width: `${Math.max(2, d.givoni.share[z] * 100)}%`, background: GIVONI_COLOUR[z], border: z === "comfort" ? "1px solid var(--rule)" : undefined }} />
          </span>
          <span className="small">{Math.round(d.givoni.share[z] * 100)} %</span>
        </div>
      ))}
    </div>
  );
}

/** Month x hour grid of how far the indoor temperature is from the comfort band. */
export function ComfortHeatmap({ grid, label }: { grid: number[][]; label: string }) {
  const cw = 12, ch = 12, L = 26, T = 4, B = 16;
  const W = L + 24 * cw, H = T + 12 * ch + B;
  const col = (v: number) => (v > 2 ? "var(--c-hot)" : v > 0.05 ? "var(--c-warm)" : v < -2 ? "var(--c-cold)" : v < -0.05 ? "var(--c-cool)" : "var(--c-ok)");
  return (
    <figure style={{ margin: 0 }}>
      <svg className="heat" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {grid.map((row, m) =>
          row.map((v, h) => <rect key={`${m}-${h}`} x={L + h * cw} y={T + m * ch} width={cw - 1} height={ch - 1} rx={1.5} fill={col(v)} />),
        )}
        {MONTHS.map((mn, m) => (
          <text key={mn} x={L - 4} y={T + m * ch + 9} textAnchor="end" fontSize={8} fill="var(--muted)">
            {mn}
          </text>
        ))}
        {[0, 6, 12, 18].map((h) => (
          <text key={h} x={L + h * cw + 1} y={H - 4} fontSize={8} fill="var(--muted)">
            {String(h).padStart(2, "0")}:00
          </text>
        ))}
      </svg>
      <figcaption className="legend">
        <span>
          <i style={{ background: "var(--c-cold)" }} />
          cold
        </span>
        <span>
          <i style={{ background: "var(--c-cool)" }} />
          cool
        </span>
        <span>
          <i style={{ background: "var(--c-ok)", border: "1px solid var(--rule)" }} />
          comfortable
        </span>
        <span>
          <i style={{ background: "var(--c-warm)" }} />
          warm
        </span>
        <span>
          <i style={{ background: "var(--c-hot)" }} />
          hot (over 2 °C too warm)
        </span>
      </figcaption>
      <details>
        <summary className="small">Show as table (°C outside the comfort band, average for each month and hour)</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
                  <th key={h} className="num">
                    {String(h).padStart(2, "0")}:00
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.map((row, m) => (
                <tr key={m}>
                  <td>{MONTHS[m]}</td>
                  {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
                    <td key={h} className="num">
                      {row[h] === 0 ? "ok" : (row[h] > 0 ? "+" : "") + r1(row[h])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export function CompareBar({ label, value, max, colour, text }: { label: string; value: number; max: number; colour: string; text: string }) {
  return (
    <div className="bar">
      <span>{label}</span>
      <span className="track" aria-hidden="true">
        <span className="fill" style={{ display: "block", width: `${Math.max(1, Math.min(100, (value / max) * 100))}%`, background: colour }} />
      </span>
      <span className="small">{text}</span>
    </div>
  );
}
