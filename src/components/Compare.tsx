"use client";
// "One family, five climates": the same 3-bedroom brief designed for the
// five demo cities, side by side.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CITIES, DEFAULT_BRIEF } from "@/core/cities";
import { designFor, type DesignResult } from "@/core/design";
import { compass, eaveAt } from "@/core/house";
import { FAMILY_NAMES } from "@/core/plan";
import { cityPlace, loadClimate, pct5, r0, r1 } from "@/lib/client";
import { Plan } from "./Plan";
import { houseFacts, roofText } from "./HouseFacts";
import { hasWebGL } from "./Viewer3D";

type Item = { id: string; name: string; r: DesignResult };

export default function Compare() {
  const [items, setItems] = useState<Item[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("Designing five houses…");
  const shot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let dead = false;
    (async () => {
      const out: Item[] = [];
      for (const c of CITIES) {
        try {
          const climate = await loadClimate(cityPlace(c.id));
          await new Promise((r) => setTimeout(r, 10));
          if (dead) return;
          const r = designFor(climate, { ...DEFAULT_BRIEF, floods: c.floods });
          out.push({ id: c.id, name: `${c.name}, ${c.country}`, r });
          setItems([...out]);
        } catch (e) {
          setMsg(`Could not load ${c.name}: ${String(e)}`);
        }
      }
      setMsg("");
      if (!hasWebGL() || !shot.current || dead) return;
      // Render a 3D picture of each house with one shared renderer.
      const { createViewer } = await import("@/viewer/index");
      const v = await createViewer(shot.current, { offscreen: { w: 640, h: 480 } });
      for (const it of out) {
        if (dead) break;
        const c = it.r.climate;
        v.setHouse(it.r.design.house, { lat: c.lat, lon: c.lon, utcOffset: c.utcOffset, cls: it.r.analysis.cls });
        v.setTime(it.r.diagnosis.hottestMonth + 1, 16.5);
        v.frame(1.25);
        await new Promise((r) => setTimeout(r, 30));
        const url = v.snapshot();
        setThumbs((t) => ({ ...t, [it.id]: url }));
      }
      v.dispose();
    })();
    return () => {
      dead = true;
    };
  }, []);

  return (
    <div className="wrap">
      <section className="panel">
        <h1>One family, five climates</h1>
        <p>
          The same brief: two adults and three children, three bedrooms, about 90 m². Ofie designs it for Accra, Delhi, Nairobi, Dhaka and Oslo. Each house below follows from its own climate data; open any of them to see the reasons and switch moves on and off.
        </p>
        {msg && (
          <p role="status" className="muted">
            {msg}
          </p>
        )}
      </section>
      <div ref={shot} aria-hidden="true" style={{ position: "absolute", left: -10000, top: 0, width: 640, height: 480 }} />
      <div className="compare-grid" style={{ marginTop: 16 }}>
        {items.map((it) => {
          const h = it.r.design.house;
          const f = houseFacts(h);
          const on = it.r.moves.filter((m) => it.r.state[m.id]);
          return (
            <article key={it.id} className="panel" aria-labelledby={`c-${it.id}`}>
              <h2 id={`c-${it.id}`}>{it.name.split(",")[0]}</h2>
              <p className="small muted">
                {it.r.diagnosis.koppen}: {it.r.diagnosis.koppenName.toLowerCase()}
              </p>
              {thumbs[it.id] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="thumb" src={thumbs[it.id]} alt={`3D view of the ${it.name.split(",")[0]} house`} />
              ) : (
                <div className="thumb" aria-hidden="true" />
              )}
              <div className="plan-wrap" style={{ marginTop: 8 }}>
                <Plan house={h} level={0} dims={false} compact />
              </div>
              <dl className="kv small" style={{ marginTop: 10 }}>
                <dt>Layout</dt>
                <dd>{FAMILY_NAMES[h.form.family] ?? h.form.family}</dd>
                <dt>Roof</dt>
                <dd>{f.rows.find((r) => r[0] === "Roof")![1].split(".")[0]}</dd>
                <dt>Walls</dt>
                <dd>{h.wall.name.split(",")[0]}</dd>
                <dt>Floor</dt>
                <dd>{h.floor.height.toFixed(1)} m up{h.floor.type === "plinth" ? ", plinth" : h.floor.type === "piers" ? ", on pilotis" : ""}</dd>
                <dt>Sun-side eaves</dt>
                <dd>
                  {h.roof.form === "flat" ? "sunshades over windows" : `${eaveAt(h.roof, h.eqAz).toFixed(1)} m (${compass(h.eqAz)})`}
                </dd>
                <dt>Ceiling</dt>
                <dd>{r1(h.ceilingHeight)} m</dd>
                <dt>Windows</dt>
                <dd>{f.rows.find((r) => r[0] === "Windows")![1].match(/\((\d+) %/)?.[1]} % of floor area</dd>
                <dt>Rain tank</dt>
                <dd>{h.tank ? `${r0(h.tank.litres)} L` : "none"}</dd>
              </dl>
              <h3 style={{ marginTop: 12 }}>
                Comfort <span className="tag est">estimate</span>
              </h3>
              <p className="small">
                {pct5(it.r.design.comfort.comfortable)} of hours comfortable, against {pct5(it.r.baseline.comfort.comfortable)} for a typical local house.
                {it.r.heated && ` Heating about ${r0(Math.round(it.r.design.energy.heatingKWh / 100) * 100)} kWh a year, against ${r0(Math.round(it.r.baseline.energy.heatingKWh / 100) * 100)}.`}
              </p>
              <h3>Main reasons</h3>
              <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
                {on.slice(0, 5).map((m) => (
                  <li key={m.id}>{m.title}</li>
                ))}
              </ul>
              <p style={{ marginTop: 10 }}>
                <Link className="btn small" href={`/?city=${it.id}`}>
                  Open the {it.name.split(",")[0]} design
                </Link>
              </p>
            </article>
          );
        })}
      </div>
      {items.length === CITIES.length && (
        <section className="panel" style={{ marginTop: 16 }} aria-labelledby="table">
          <h2 id="table">Side by side</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th />
                  {items.map((it) => (
                    <th key={it.id}>{it.name.split(",")[0]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ["Average temperature", (r: DesignResult) => `${r1(r.diagnosis.annualMean)} °C`],
                  ["Day-night swing", (r: DesignResult) => `${r1(r.diagnosis.swing)} °C`],
                  ["Rain a year", (r: DesignResult) => `${r0(r.diagnosis.rainYear)} mm`],
                  ["Plan form", (r: DesignResult) => FAMILY_NAMES[r.design.house.form.family] ?? r.design.house.form.family],
                  ["Turned", (r: DesignResult) => `${r.design.house.form.turn}°`],
                  ["Roof", (r: DesignResult) => `${roofText(r.design.house)}${r.design.house.roof.insulationMm ? `, ${r.design.house.roof.insulationMm} mm insulation` : ""}`],
                  ["Walls", (r: DesignResult) => r.design.house.wall.name.split(",")[0]],
                  ["Floor height", (r: DesignResult) => `${r.design.house.floor.height.toFixed(1)} m`],
                  ["Glazing", (r: DesignResult) => r.design.house.glazing.name.split(",")[0]],
                  ["Fans", (r: DesignResult) => (r.design.house.fans ? String(r.design.house.fans) : "none")],
                  ["Comfortable hours (estimate)", (r: DesignResult) => `${pct5(r.design.comfort.comfortable)} vs ${pct5(r.baseline.comfort.comfortable)}`],
                  ["Hottest hour indoors (estimate)", (r: DesignResult) => `${(Math.round(r.design.comfort.peakOp * 2) / 2).toFixed(1)} °C vs ${(Math.round(r.baseline.comfort.peakOp * 2) / 2).toFixed(1)} °C`],
                ].map(([label, fn]) => (
                  <tr key={label as string}>
                    <th>{label as string}</th>
                    {items.map((it) => (
                      <td key={it.id}>{(fn as (r: DesignResult) => string)(it.r)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>
            "vs" compares with a typical local house of the same size. All comfort and energy figures are estimates from a simple model that has not yet been checked against EnergyPlus.
          </p>
        </section>
      )}
    </div>
  );
}
