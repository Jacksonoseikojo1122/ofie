// The printable plan sheet (A4). Hidden on screen; window.print() shows only this.
import type { DesignResult } from "@/core/design";
import { CITE } from "@/core/sources-cited";
import { houseFacts, scheduleOf } from "./HouseFacts";
import { Plan } from "./Plan";

export function PrintSheet({ r, placeName }: { r: DesignResult; placeName: string }) {
  const h = r.design.house;
  const f = houseFacts(h);
  const sched = scheduleOf(h);
  const date = new Date().toISOString().slice(0, 10);
  const pct = (x: number) => `${Math.round((x * 100) / 5) * 5} %`;
  return (
    <div className="print-sheet" aria-hidden="true">
      <section className="page">
        <h1>
          Ofie house plan: {placeName}
        </h1>
        <p>
          {h.brief.beds}-bedroom house for {h.brief.people} people. Climate {r.diagnosis.koppen} ({r.diagnosis.koppenName}). Made with Ofie on {date}. Dimensions in metres, to wall centre lines, on a 0.6 m grid.
        </p>
        <div className="plan-wrap">
          <Plan house={h} level={0} title={h.levels === 2 ? "Ground floor" : "Floor plan"} id="print-plan-0" />
        </div>
        {h.levels === 2 && (
          <div className="plan-wrap" style={{ marginTop: 8 }}>
            <Plan house={h} level={1} title="Upper floor" id="print-plan-1" />
          </div>
        )}
        <table style={{ marginTop: 8 }}>
          <tbody>
            {f.rows.map(([k, v]) => (
              <tr key={k}>
                <th style={{ width: "22%" }}>{k}</th>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="page">
        <h2>Window and door schedule</h2>
        <table>
          <thead>
            <tr>
              <th>Ref</th>
              <th>Room</th>
              <th>Type</th>
              <th>Width x height</th>
              <th>Sill (m)</th>
              <th>Faces</th>
            </tr>
          </thead>
          <tbody>
            {sched.map((s) => (
              <tr key={s.ref}>
                <td>{s.ref}</td>
                <td>{s.room}</td>
                <td>{s.type}</td>
                <td>{s.size}</td>
                <td>{s.sill}</td>
                <td>{s.facing}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2 style={{ marginTop: 12 }}>Materials (rough quantities)</h2>
        <table>
          <tbody>
            {r.materials.map((l) => (
              <tr key={l.item}>
                <td>{l.item}</td>
                <td style={{ textAlign: "right" }}>
                  {l.qty.toLocaleString("en-GB")} {l.unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="page">
        <h2>Why the house is like this</h2>
        <ul>
          {r.moves
            .filter((m) => r.state[m.id])
            .map((m) => (
              <li key={m.id} style={{ marginBottom: 4 }}>
                <b>{m.title}.</b> {m.effect} {m.reason} <i>({m.sources.map((k) => CITE[k].short).join("; ")})</i>
              </li>
            ))}
        </ul>
        <h2>Comfort estimate</h2>
        <p>
          Comfortable hours without air-conditioning (estimate): this design about {pct(r.design.comfort.comfortable)}, a typical local house of the same size about {pct(r.baseline.comfort.comfortable)}. Simple hourly model (ISO 13790 with a roof node), ASHRAE 55 adaptive comfort. Not yet checked against EnergyPlus; read as plus or minus about 10 points.
        </p>
        <h2>Please note</h2>
        <p>
          This sheet is a design starting point. It is not a construction drawing. Ofie does not check structure, foundations, fire safety, earthquakes or local building regulations. Have a qualified person check the design and get the permits your area needs. Weather data by Open-Meteo.com (ERA5, CC BY 4.0).
        </p>
      </section>
    </div>
  );
}
