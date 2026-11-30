"use client";
// The designer page: place -> brief -> climate -> house (3D and plan) ->
// why cards with switches -> comfort estimate -> rain -> materials -> export.
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CITIES, HOUSE_TYPES } from "@/core/cities";
import type { ClimateYear } from "@/core/climate";
import { MONTHS } from "@/core/climate";
import { designFor, moveValue, type DesignResult, type MoveValue } from "@/core/design";
import type { Brief } from "@/core/house";
import { compass } from "@/core/house";
import { MOVE_ORDER, type MoveId, type MoveState } from "@/core/strategies";
import { CITE, type Citation } from "@/core/sources-cited";
import { FAMILY_NAMES } from "@/core/plan";
import { cityPlace, download, fmtLat, fmtLon, loadClimate, nice, pct5, r0, r1, readUrl, writeUrl, type Place } from "@/lib/client";
import { ComfortHeatmap, CompareBar, GivoniBars, MonthlyClimate, WindRose } from "./charts";
import { FactsList, houseFacts } from "./HouseFacts";
import { Plan } from "./Plan";
import { PrintSheet } from "./PrintSheet";
import { hasWebGL } from "./Viewer3D";

const Viewer3D = dynamic(() => import("./Viewer3D"), { ssr: false, loading: () => <div className="viewer"><div className="loading">Loading the 3D view…</div></div> });
const MapPicker = dynamic(() => import("./MapPicker"), { ssr: false });

type GeoResult = { name: string; country?: string; admin1?: string; latitude: number; longitude: number };

export default function Designer() {
  const [place, setPlace] = useState<Place>(() => cityPlace("accra"));
  const [brief, setBrief] = useState<Brief>({ beds: 3, people: 5, floods: "unsure", terrain: "suburban", style: "futuristic" });
  const [overrides, setOverrides] = useState<Partial<MoveState>>({});
  const [climate, setClimate] = useState<ClimateYear | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<DesignResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [values, setValues] = useState<Partial<Record<MoveId, MoveValue>>>({});
  const [view, setView] = useState<"3d" | "plan">("3d");
  const [month, setMonth] = useState(3);
  const [hour, setHour] = useState(16.5);
  const [playing, setPlaying] = useState(false);
  const [cutaway, setCutaway] = useState(false);
  const [big, setBig] = useState(false);
  const [alt, setAlt] = useState(0);
  const [sun, setSun] = useState<{ altitude: number; azimuth: number } | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [query, setQuery] = useState("");
  const [geo, setGeo] = useState<GeoResult[] | null>(null);
  const [geoMsg, setGeoMsg] = useState("");
  const [heatFor, setHeatFor] = useState<"design" | "baseline">("design");
  const [ready, setReady] = useState(false);

  // Read the URL once on load.
  useEffect(() => {
    const s = readUrl(window.location.search);
    setPlace(s.place);
    setBrief(s.brief);
    setOverrides(s.overrides);
    setAlt(s.alt);
    if (!hasWebGL()) setView("plan");
    setReady(true);
  }, []);

  // Keep the URL in step so a design can be shared by link.
  useEffect(() => {
    if (!ready) return;
    const url = `${window.location.pathname}${writeUrl({ place, brief, overrides, alt })}`;
    window.history.replaceState(null, "", url);
  }, [ready, place, brief, overrides, alt]);

  // Climate.
  useEffect(() => {
    if (!ready) return;
    let dead = false;
    setLoading(true);
    setError(null);
    setResult(null);
    setClimate(null);
    loadClimate(place)
      .then((c) => {
        if (dead) return;
        setClimate(c);
        setLoading(false);
      })
      .catch((e: Error) => {
        if (dead) return;
        setError(e.message);
        setLoading(false);
      });
    return () => {
      dead = true;
    };
  }, [ready, place]);

  // Design and simulation (synchronous, about 0.1-0.5 s; yield first so the UI can show "working").
  useEffect(() => {
    if (!climate) return;
    setBusy(true);
    const t = setTimeout(() => {
      const r = designFor(climate, brief, overrides, alt);
      setResult(r);
      setValues({});
      setBusy(false);
      setMonth((m) => (m === 3 && r.diagnosis.hottestMonth !== 2 ? r.diagnosis.hottestMonth + 1 : m));
    }, 20);
    return () => clearTimeout(t);
  }, [climate, brief, overrides, alt]);

  // What each move is worth, one at a time so the page stays responsive.
  useEffect(() => {
    if (!result || !climate) return;
    let i = 0;
    let timer = 0 as unknown as ReturnType<typeof setTimeout>;
    const step = () => {
      if (i >= MOVE_ORDER.length) return;
      const id = MOVE_ORDER[i++];
      const v = moveValue(climate, brief, result.state, id, result.design);
      setValues((p) => ({ ...p, [id]: v }));
      timer = setTimeout(step, 10);
    };
    timer = setTimeout(step, 60);
    return () => clearTimeout(timer);
  }, [result, climate, brief]);

  // Escape closes the full-screen 3D view.
  useEffect(() => {
    if (!big) return;
    const f = (e: KeyboardEvent) => e.key === "Escape" && setBig(false);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [big]);

  // Play a day.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setHour((h) => (h >= 19 ? 5 : Math.round((h + 0.25) * 100) / 100)), 140);
    return () => clearInterval(id);
  }, [playing]);

  const toggleMove = useCallback(
    (id: MoveId) => {
      if (!result) return;
      const next = !result.state[id];
      const auto = result.moves.find((m) => m.id === id)!;
      const def = auto.auto ? !auto.auto.from : auto.fired;
      setAlt(0);
      setOverrides((o) => {
        const n = { ...o };
        if (next === def) delete n[id];
        else n[id] = next;
        if (id === "courtyard" && next) n.compactWarm = false;
        if (id === "compactWarm" && next) n.courtyard = false;
        return n;
      });
    },
    [result],
  );

  const pickCity = (id: string) => {
    const p = cityPlace(id);
    const c = CITIES.find((x) => x.id === id)!;
    setPlace(p);
    setBrief((b) => ({ ...b, floods: c.floods }));
    setOverrides({});
    setAlt(0);
  };

  const pickPoint = (lat: number, lon: number, name?: string) => {
    setPlace({ kind: "point", lat, lon, name: name ?? `${fmtLat(lat)}, ${fmtLon(lon)}` });
    setOverrides({});
    setAlt(0);
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    setGeoMsg("Searching…");
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`);
      const j = (await r.json()) as { results?: GeoResult[] };
      setGeo(j.results ?? []);
      setGeoMsg(j.results?.length ? "" : "No places found. Try a nearby town, or pick on the map.");
    } catch {
      setGeoMsg("Search needs a connection. You can still use the five demo cities.");
    }
  };

  const locate = () => {
    if (!navigator.geolocation) return setGeoMsg("This browser cannot share its location.");
    setGeoMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGeoMsg("");
        pickPoint(p.coords.latitude, p.coords.longitude, "My location");
      },
      () => setGeoMsg("Location was not shared. Search or pick on the map instead."),
      { timeout: 10000 },
    );
  };

  const viewerPlace = useMemo(
    () => (result ? { lat: result.climate.lat, lon: result.climate.lon, utcOffset: result.climate.utcOffset, cls: result.analysis.cls } : null),
    [result],
  );

  const d = result?.diagnosis;
  const h = result?.design.house;
  const heated = result?.heated;

  return (
    <>
      <div className="wrap no-print">
        <div className="cols">
          {/* LEFT COLUMN */}
          <div className="stack col">
            <section className="panel o1" aria-labelledby="where">
              <h1 id="where">Where will you build?</h1>
              <p className="muted">Pick one of the five demo cities, search for a town, or choose a point on the map.</p>
              <div className="chips" role="group" aria-label="Demo cities">
                {CITIES.map((c) => (
                  <button key={c.id} type="button" className="btn" aria-pressed={place.kind === "city" && place.id === c.id} onClick={() => pickCity(c.id)}>
                    {c.name}
                  </button>
                ))}
              </div>
              <form onSubmit={search} className="row" style={{ marginTop: 12 }} role="search">
                <label htmlFor="q" className="sr-only">
                  Search for a town or city
                </label>
                <input id="q" type="search" placeholder="Search a town, e.g. Kumasi" value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: "1 1 180px", width: "auto" }} />
                <button className="btn" type="submit">
                  Search
                </button>
              </form>
              {geo && geo.length > 0 && (
                <ul className="results-list" aria-label="Search results">
                  {geo.map((g) => (
                    <li key={`${g.latitude},${g.longitude}`}>
                      <button
                        type="button"
                        onClick={() => {
                          pickPoint(g.latitude, g.longitude, [g.name, g.admin1, g.country].filter(Boolean).join(", "));
                          setGeo(null);
                        }}
                      >
                        {[g.name, g.admin1, g.country].filter(Boolean).join(", ")} <span className="muted small">({fmtLat(g.latitude)}, {fmtLon(g.longitude)})</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="row" style={{ marginTop: 10 }}>
                <button type="button" className="btn small" aria-expanded={showMap} onClick={() => setShowMap((s) => !s)}>
                  {showMap ? "Hide map" : "Pick on a map"}
                </button>
                <button type="button" className="btn small" onClick={locate}>
                  Use my location
                </button>
              </div>
              {geoMsg && (
                <p className="small muted" role="status" style={{ marginTop: 8 }}>
                  {geoMsg}
                </p>
              )}
              {showMap && (
                <div style={{ marginTop: 10 }}>
                  <MapPicker lat={place.lat} lon={place.lon} onPick={(la, lo) => pickPoint(la, lo)} />
                </div>
              )}
              <p className="small" style={{ marginTop: 10 }}>
                <b>{place.name}</b> <span className="muted">· {fmtLat(place.lat)}, {fmtLon(place.lon)}</span>
              </p>
            </section>

            <section className="panel o2" aria-labelledby="who">
              <h2 id="who">The house</h2>
              <div className="field">
                <label htmlFor="type">House type</label>
                <select
                  id="type"
                  value={brief.beds}
                  onChange={(e) => {
                    const t = HOUSE_TYPES.find((x) => x.beds === Number(e.target.value))!;
                    setBrief((b) => ({ ...b, beds: t.beds, people: t.people }));
                  }}
                >
                  {HOUSE_TYPES.map((t) => (
                    <option key={t.beds} value={t.beds}>
                      {t.name} ({t.size}, {t.people} people)
                    </option>
                  ))}
                </select>
              </div>
              <fieldset>
                <legend>Style</legend>
                <div className="radio-row">
                  {(
                    [
                      ["futuristic", "Futuristic"],
                      ["contemporary", "Contemporary"],
                      ["simple", "Simple build"],
                    ] as const
                  ).map(([v, label]) => (
                    <label key={v}>
                      <input type="radio" name="style" value={v} checked={(brief.style ?? "futuristic") === v} onChange={() => setBrief((b) => ({ ...b, style: v }))} />
                      {label}
                    </label>
                  ))}
                </div>
                <p className="small muted" style={{ marginTop: 4 }}>
                  {(brief.style ?? "futuristic") === "futuristic"
                    ? "Fluid forms shaped by the climate: curved plans that turn to the breeze or wrap a courtyard, shell roofs whose eaves deepen where the sun needs it, perforated screens that get denser where the sun is stronger."
                    : brief.style === "contemporary"
                      ? "Straight-lined modern forms: bars, L and U plans, thin roof planes, tall glazing where the eaves protect it, sun screens."
                      : "Plain and cheap to build: block walls, a sheet roof on timber, ordinary windows. The same climate moves apply."}
                </p>
              </fieldset>
              <fieldset>
                <legend>Does water stand on the plot in the rainy season?</legend>
                <div className="radio-row">
                  {(["yes", "no", "unsure"] as const).map((f) => (
                    <label key={f}>
                      <input type="radio" name="floods" value={f} checked={brief.floods === f} onChange={() => setBrief((b) => ({ ...b, floods: f }))} />
                      {f === "yes" ? "Yes" : f === "no" ? "No" : "Not sure"}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="field">
                <label htmlFor="terrain">Surroundings</label>
                <select id="terrain" value={brief.terrain} onChange={(e) => setBrief((b) => ({ ...b, terrain: e.target.value as Brief["terrain"] }))}>
                  <option value="open">Open country (few buildings or trees)</option>
                  <option value="suburban">Town or suburb</option>
                  <option value="urban">Dense city</option>
                </select>
              </div>
              <p className="small muted">Surroundings change how much wind reaches the windows.</p>
            </section>

            {loading && <section className="panel o3" role="status">Getting climate data for {place.name}… A new place can take up to a minute the first time.</section>}
            {error && (
              <section className="panel note o3" role="alert">
                <p>
                  <b>Could not get climate data.</b> {error}
                </p>
                <p>The five demo cities work offline.</p>
              </section>
            )}

            {d && result && (
              <section className="panel o7" aria-labelledby="climate">
                <div className="section-title">
                  <h2 id="climate">The climate here</h2>
                  <span className="tag">{d.koppen}</span>
                </div>
                <p>
                  {d.koppenName}. {climateSentence(result)}
                </p>
                <dl className="facts">
                  <div>
                    <dt>Average temperature</dt>
                    <dd>{r1(d.annualMean)} °C</dd>
                  </div>
                  <div>
                    <dt>Day to night swing</dt>
                    <dd>{r1(d.swing)} °C</dd>
                  </div>
                  <div>
                    <dt>Humidity</dt>
                    <dd>{r0(d.rhMean)} %</dd>
                  </div>
                  <div>
                    <dt>Rain a year</dt>
                    <dd>{r0(d.rainYear)} mm</dd>
                  </div>
                  <div>
                    <dt>Hours above 35 °C</dt>
                    <dd>{r0(d.over35)}</dd>
                  </div>
                  <div>
                    <dt>Heating degree-days</dt>
                    <dd>{r0(d.hdd)}</dd>
                  </div>
                </dl>
                <h3 style={{ marginTop: 16 }}>Month by month</h3>
                <MonthlyClimate d={d} ranges={result.climate.ranges} />
                <div className="grid2" style={{ marginTop: 12 }}>
                  <WindRose rose={d.roseHot} label={d.roseHot === d.roseAll ? "Wind over the year" : "Wind in the hot hours"} />
                  <div>
                    <h3>What would make it comfortable</h3>
                    <p className="small muted">Share of hours in each zone of the Givoni building bioclimatic chart, from outdoor conditions.</p>
                    <GivoniBars d={d} />
                  </div>
                </div>
                <p className="small muted" style={{ marginTop: 12 }}>
                  Typical year built from {result.climate.years[0]} to {result.climate.years[1]} {result.climate.source === "open-meteo" ? "ERA5 reanalysis" : result.climate.source} data for a grid cell about 11 km across ({result.climate.cell}). It describes the regional climate, not your street.
                </p>
              </section>
            )}

            {result && (
              <section className="panel o5" aria-labelledby="why">
                <div className="section-title">
                  <h2 id="why">Why this design</h2>
                  {Object.keys(overrides).length > 0 && (
                    <button type="button" className="btn small" onClick={() => setOverrides({})}>
                      Reset to Ofie's choices
                    </button>
                  )}
                </div>
                <p className="small muted">Each move comes from the climate. Switch one off (or on) to see the house and the comfort estimate change.</p>
                {result.moves.map((m) => {
                  const on = result.state[m.id];
                  const v = values[m.id];
                  return (
                    <article key={m.id} className={`move${on ? "" : " off"}`} aria-labelledby={`mv-${m.id}`}>
                      <div className="move-head">
                        <div>
                          <h3 id={`mv-${m.id}`}>{m.title}</h3>
                          <span className="small muted">{on ? (m.fired || m.auto ? "In this design" : "Switched on by you") : m.fired && !m.auto ? "Switched off by you" : "Not used here"}</span>
                        </div>
                        <button type="button" role="switch" className="switch" aria-checked={on} aria-labelledby={`mv-${m.id}`} onClick={() => toggleMove(m.id)} disabled={busy} />
                      </div>
                      {on && <p className="effect">{m.effect}</p>}
                      <p className="why">{m.reason}</p>
                      {m.auto && (
                        <p className="small">
                          The rules {m.auto.from ? "chose" : "did not choose"} this, but the comfort check found {m.auto.from ? "leaving it out" : "adding it"} gives {m.auto.gain}, so Ofie {m.auto.from ? "left it out" : "added it"}.
                        </p>
                      )}
                      <p className="value">{valueText(on, v, !!heated)}</p>
                      <details>
                        <summary>Sources</summary>
                        <ul>
                          {m.sources.map((k) => {
                            const c: Citation = CITE[k];
                            return (
                            <li key={k}>
                              {c.full}{" "}
                              {c.url ? (
                                <a href={c.url} target="_blank" rel="noreferrer">
                                  link
                                </a>
                              ) : null}
                            </li>
                            );
                          })}
                        </ul>
                      </details>
                    </article>
                  );
                })}
              </section>
            )}
          </div>

          {/* RIGHT COLUMN */}
          <div className="stack col">
            <section className="panel o4" aria-labelledby="house" style={{ position: "relative" }}>
              <div className="section-title">
                <h2 id="house">{h ? houseTitle(result!) : "Your house"}</h2>
                {busy && (
                  <span className="tag" role="status">
                    Working…
                  </span>
                )}
              </div>
              <div className="tabs" role="tablist" aria-label="View">
                <button role="tab" type="button" className="btn small" aria-selected={view === "3d"} aria-pressed={view === "3d"} onClick={() => setView("3d")}>
                  3D
                </button>
                <button role="tab" type="button" className="btn small" aria-selected={view === "plan"} aria-pressed={view === "plan"} onClick={() => setView("plan")}>
                  Plan
                </button>
                {view === "3d" && (
                  <button type="button" className="btn small" aria-pressed={cutaway} onClick={() => setCutaway((c) => !c)}>
                    {cutaway ? "Show roof" : "Look inside"}
                  </button>
                )}
                {view === "3d" && (
                  <button type="button" className="btn small" onClick={() => setBig(true)}>
                    Full screen
                  </button>
                )}
              </div>
              {h && viewerPlace && view === "3d" && (
                <>
                  <div className={big ? "viewer-big" : undefined}>
                    {big && (
                      <button type="button" className="btn small viewer-close" onClick={() => setBig(false)} autoFocus>
                        Close full screen
                      </button>
                    )}
                  <Viewer3D house={h} place={viewerPlace} month={month} hour={hour} cutaway={cutaway} onSun={setSun} label={`3D view of the house for ${place.name}, sun at ${hourText(hour)} in ${MONTHS[month - 1]}`} />
                  </div>
                  <div className="timebar">
                    <label htmlFor="month" className="sr-only">
                      Month
                    </label>
                    <select id="month" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                      {MONTHS.map((mn, i) => (
                        <option key={mn} value={i + 1}>
                          {mn} 21
                        </option>
                      ))}
                    </select>
                    <div>
                      <label htmlFor="hour" className="sr-only">
                        Time of day
                      </label>
                      <input id="hour" type="range" min={4} max={20} step={0.25} value={hour} onChange={(e) => setHour(Number(e.target.value))} aria-valuetext={hourText(hour)} />
                    </div>
                    <button type="button" className="btn small" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
                      {playing ? "Pause" : "Play a day"}
                    </button>
                  </div>
                  <p className="small muted" style={{ marginTop: 6 }} aria-live="polite">
                    {hourText(hour)} local standard time.{" "}
                    {sun && (sun.altitude > 0 ? `Sun ${r0(sun.altitude)}° up, in the ${compass(sun.azimuth)} (azimuth ${r0(sun.azimuth)}°).` : "The sun is below the horizon.")} Drag to turn the house; Ctrl and scroll, or pinch, to zoom. The yellow line is this month's sun path; the faint lines are June and December.
                  </p>
                </>
              )}
              {h && view === "plan" && (
                <div className={`plans${h.levels === 2 ? " two" : ""}`}>
                  <div className="plan-wrap">
                    <Plan house={h} level={0} title={h.levels === 2 ? "Ground floor" : undefined} id="plan-0" />
                  </div>
                  {h.levels === 2 && (
                    <div className="plan-wrap">
                      <Plan house={h} level={1} title="Upper floor" id="plan-1" />
                    </div>
                  )}
                </div>
              )}
              {result && result.alternatives.length > 1 && (
                <div style={{ marginTop: 12 }}>
                  <h3 style={{ marginBottom: 6 }}>Layouts the search found</h3>
                  <div className="chips" role="group" aria-label="Alternative layouts">
                    {result.alternatives.map((x, i) => (
                      <button key={i} type="button" className="btn small" aria-pressed={result.alt === i} onClick={() => setAlt(i)}>
                        {i === 0 ? "Best: " : ""}
                        {FAMILY_NAMES[x.family] ?? x.family}
                        {result.alternatives.filter((y) => y.family === x.family).length > 1 ? `, ${x.label.match(/radius [\d.]+ m/)?.[0] ?? `option ${i + 1}`}` : ""} ({result.heated ? `${Math.round(x.heatingKWh / 100) * 100} kWh heat` : `${Math.round(x.comfortable * 100)} % comfortable`})
                      </button>
                    ))}
                  </div>
                  <p className="small muted" style={{ marginTop: 6 }}>
                    Ofie built every plan form this climate and these moves allow, ran each through the comfort model and ranked them (estimates). {result.alternatives[result.alt].why}
                  </p>
                </div>
              )}
              {h && (
                <div style={{ marginTop: 14 }}>
                  <FactsList h={h} />
                  {h.notes.map((n) => (
                    <p key={n} className="small muted" style={{ marginTop: 8 }}>
                      {n}
                    </p>
                  ))}
                </div>
              )}
            </section>

            {result && (
              <section className="panel o6" aria-labelledby="comfort">
                <div className="section-title">
                  <h2 id="comfort">How comfortable, without air-conditioning?</h2>
                  <span className="tag est">Estimate</span>
                </div>
                <ComfortSummary r={result} />
                <div className="row" style={{ marginTop: 14, justifyContent: "space-between" }}>
                  <h3 style={{ margin: 0 }}>Hour by hour, through the year</h3>
                  <div className="row" role="group" aria-label="Which house">
                    <button type="button" className="btn small" aria-pressed={heatFor === "design"} onClick={() => setHeatFor("design")}>
                      This design
                    </button>
                    <button type="button" className="btn small" aria-pressed={heatFor === "baseline"} onClick={() => setHeatFor("baseline")}>
                      Typical house
                    </button>
                  </div>
                </div>
                <ComfortHeatmap grid={(heatFor === "design" ? result.design : result.baseline).comfort.grid} label={`Comfort by month and hour for the ${heatFor === "design" ? "designed" : "typical"} house`} />
                <div className="note" style={{ marginTop: 12 }}>
                  <p>
                    <b>These are estimates from a simple model</b> (ISO 13790 hourly method with a roof node, CIBSE AM10 airflow, ASHRAE 55 adaptive comfort). They are for comparing designs, not a promise. Until Ofie has been checked against EnergyPlus, read them as plus or minus about 10 points. Real results depend on neighbours, trees, how windows are used and how the house is built.
                  </p>
                </div>
              </section>
            )}

            {result?.rain && (
              <section className="panel o8" aria-labelledby="rain">
                <div className="section-title">
                  <h2 id="rain">Rainwater</h2>
                  <span className="tag est">Estimate</span>
                </div>
                <RainPanel r={result} />
              </section>
            )}

            {result && (
              <section className="panel o9" aria-labelledby="mats">
                <div className="section-title">
                  <h2 id="mats">Materials, roughly</h2>
                  <span className="tag est">Plus or minus 10-20 %</span>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th className="num">Quantity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.materials.map((l) => (
                        <tr key={l.item}>
                          <td>
                            {l.item}
                            {l.note && <div className="small muted">{l.note}</div>}
                          </td>
                          <td className="num">
                            {l.qty.toLocaleString("en-GB")} {l.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="small muted" style={{ marginTop: 8 }}>
                  Quantities only, from the drawing. Prices are not included yet. A builder or quantity surveyor should check them before you buy.
                </p>
              </section>
            )}

            {result && (
              <section className="panel o10" aria-labelledby="export">
                <h2 id="export">Take it with you</h2>
                <div className="row">
                  <button type="button" className="btn primary" onClick={() => window.print()}>
                    Print the plan
                  </button>
                  <button type="button" className="btn" onClick={() => downloadPlan(result)}>
                    Download plan (SVG)
                  </button>
                  <button type="button" className="btn" onClick={() => download(`ofie-${slug(place.name)}.json`, JSON.stringify({ place, brief, moves: result.state, house: result.design.house }, null, 2), "application/json")}>
                    Download design (JSON)
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      navigator.clipboard?.writeText(window.location.href);
                    }}
                  >
                    Copy link
                  </button>
                </div>
                <p className="small muted" style={{ marginTop: 8 }}>
                  The printed sheet has the plan with dimensions, a window and door schedule, the materials list and the reasons. It is a starting point for a draughtsman or mason, not a construction drawing: Ofie does not check structure, fire safety or local building rules.
                </p>
              </section>
            )}
          </div>
        </div>
      </div>
      {result && <PrintSheet r={result} placeName={place.name} />}
    </>
  );
}

function hourText(h: number) {
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "place";
}

function houseTitle(r: DesignResult) {
  const f = houseFacts(r.design.house);
  return `A ${r.design.house.brief.beds}-bedroom house, about ${Math.round(f.areas.gross / 5) * 5} m²`;
}

function climateSentence(r: DesignResult) {
  const a = r.analysis, d = r.diagnosis;
  switch (a.cls) {
    case "hot-humid":
      return `Warm and humid most of the year, with only about ${r1(d.swing)} °C between day and night. Moving air and shade matter most.`;
    case "hot-dry":
      return `Very hot spells (about ${r0(d.over35)} hours a year above 35 °C) with big swings between day and night. Shade, heavy walls and cool night air matter most.`;
    case "mild":
      return `Mild, with cool nights. Keeping the day's warmth for the night matters more than cooling.`;
    case "cold":
      return `Cold for much of the year. Keeping heat in matters most.`;
  }
}

function valueText(on: boolean, v: MoveValue | undefined, heated: boolean) {
  if (!v) return "Working out what this is worth…";
  const pts = Math.round(Math.abs(v.comfortDelta) * 100);
  const helps = v.comfortDelta > 0;
  const heat = Math.round(Math.abs(v.heatingDelta) / 50) * 50;
  if (heated && heat >= 50) {
    if (on) return v.heatingDelta > 0 ? `Saves about ${heat.toLocaleString("en-GB")} kWh of heating a year here (estimate).` : `In this model it adds about ${heat.toLocaleString("en-GB")} kWh of heating a year.`;
    return v.heatingDelta > 0 ? `Switching it on would add about ${heat.toLocaleString("en-GB")} kWh of heating a year (estimate).` : `Switching it on would save about ${heat.toLocaleString("en-GB")} kWh of heating a year (estimate).`;
  }
  if (pts < 1) return "Little effect on comfortable hours in this model.";
  if (on) return helps ? `Worth about ${pts} more comfortable hours in every 100 here (estimate).` : `In this model it costs about ${pts} comfortable hours in every 100. You can switch it off.`;
  return helps ? `Switching it on would cost about ${pts} comfortable hours in every 100 (estimate).` : `Switching it on would add about ${pts} comfortable hours in every 100 (estimate).`;
}

function ComfortSummary({ r }: { r: DesignResult }) {
  const dc = r.design.comfort, bc = r.baseline.comfort;
  const heated = r.heated;
  const ac = (x: number) => (x < 30 ? "almost none" : `${nice(x * 0.7).toLocaleString("en-GB")} to ${nice(x * 1.3).toLocaleString("en-GB")} kWh a year`);
  return (
    <div>
      <div className="grid2">
        <div>
          <p className="small muted" style={{ marginBottom: 2 }}>
            Comfortable hours, this design
          </p>
          <p className="big" style={{ color: "var(--design)" }}>
            {pct5(dc.comfortable)}
          </p>
        </div>
        <div>
          <p className="small muted" style={{ marginBottom: 2 }}>
            Typical local house of the same size
          </p>
          <p className="big" style={{ color: "var(--baseline)" }}>
            {pct5(bc.comfortable)}
          </p>
        </div>
      </div>
      <div className="compare-bars" style={{ marginTop: 12 }}>
        <CompareBar label="Too warm, this design" value={(dc.hours.warm + dc.hours.hot) / 87.6} max={100} colour="var(--c-warm)" text={pct5((dc.hours.warm + dc.hours.hot) / 8760)} />
        <CompareBar label="Too warm, typical house" value={(bc.hours.warm + bc.hours.hot) / 87.6} max={100} colour="var(--c-warm)" text={pct5((bc.hours.warm + bc.hours.hot) / 8760)} />
        <CompareBar label="Too cool, this design" value={(dc.hours.cool + dc.hours.cold) / 87.6} max={100} colour="var(--c-cool)" text={pct5((dc.hours.cool + dc.hours.cold) / 8760)} />
        <CompareBar label="Too cool, typical house" value={(bc.hours.cool + bc.hours.cold) / 87.6} max={100} colour="var(--c-cool)" text={pct5((bc.hours.cool + bc.hours.cold) / 8760)} />
      </div>
      <dl className="kv" style={{ marginTop: 14 }}>
        <dt>Hottest hour indoors</dt>
        <dd>
          about {(Math.round(dc.peakOp * 2) / 2).toFixed(1)} °C (typical house {(Math.round(bc.peakOp * 2) / 2).toFixed(1)} °C)
        </dd>
        {!heated && dc.heatStress > 50 && (
          <>
            <dt>Humid heat</dt>
            <dd>
              about {r0(Math.round(dc.heatStress / 50) * 50)} hours a year indoors feel like over 32 °C once humidity is counted (typical house {r0(Math.round(bc.heatStress / 50) * 50)}). The comfort model above does not count humidity.
            </dd>
          </>
        )}
        {heated ? (
          <>
            <dt>Heating to 21 °C</dt>
            <dd>
              {nice(r.design.energy.heatingKWh * 0.75).toLocaleString("en-GB")} to {nice(r.design.energy.heatingKWh * 1.25).toLocaleString("en-GB")} kWh of heat a year (typical older house {nice(r.baseline.energy.heatingKWh * 0.75).toLocaleString("en-GB")} to {nice(r.baseline.energy.heatingKWh * 1.25).toLocaleString("en-GB")})
            </dd>
          </>
        ) : (
          <>
            <dt>If you add air-conditioning</dt>
            <dd>
              {ac(r.design.energy.acKWh)} of electricity to cool to 26 °C (typical house {ac(r.baseline.energy.acKWh)}). Rough: it leaves out drying the air.
            </dd>
          </>
        )}
        {dc.outsideModel > 0 && (
          <>
            <dt>Model limits</dt>
            <dd>On about {r0(dc.outsideModel)} hours a year it is hotter than the adaptive comfort model was built for (prevailing outdoor mean above 33.5 °C). Those hours are judged as if at the limit.</dd>
          </>
        )}
        {dc.staticHours > 0 && (
          <>
            <dt>Cold months</dt>
            <dd>In {r0(dc.staticHours / 24)} days of cold weather the house is assumed heated and judged against a fixed 20-26 °C band (EN 16798-1), because the adaptive model does not apply.</dd>
          </>
        )}
      </dl>
      <p className="small muted" style={{ marginTop: 8 }}>
        The typical house is a plain box of the same size and orientation: {r.baseline.house.wall.name.toLowerCase()}, {r.baseline.house.roof.covering.toLowerCase()} with {r.baseline.house.roof.insulationMm ? `${r.baseline.house.roof.insulationMm} mm` : "no"} insulation, {r.baseline.house.glazing.name.toLowerCase()}, short eaves, no fans.
      </p>
    </div>
  );
}

function RainPanel({ r }: { r: DesignResult }) {
  const rain = r.rain!;
  return (
    <div>
      <p>
        The roof catches rain on about {r0(rain.plan)} m² of plan area. In a typical year that could give about {r0(Math.round(rain.yearly / 1000))} m³ ({r0(Math.round(rain.yearly / 100) * 100)} litres). Planned use: {rain.demand} litres a day for washing, laundry and flushing.
      </p>
      {rain.sizing && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Tank</th>
                <th className="num">Days the tank meets the need</th>
                <th className="num">In the driest year</th>
              </tr>
            </thead>
            <tbody>
              {rain.sizing.runs.map((t) => (
                <tr key={t.litres} style={t.litres === rain.sizing!.pick.litres ? { fontWeight: 700 } : undefined}>
                  <td>
                    {t.litres.toLocaleString("en-GB")} litres{t.litres === rain.sizing!.pick.litres ? " (suggested)" : ""}
                  </td>
                  <td className="num">{Math.round(t.reliability * 100)} %</td>
                  <td className="num">{Math.round(t.dryYearReliability * 100)} %</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted" style={{ marginTop: 8 }}>
        Daily tank model (yield after spillage, Fewkes and Butler 2000) run on every day of {r.climate.years[0]}-{r.climate.years[1]}. Treat roof water as not safe to drink without treatment.
      </p>
    </div>
  );
}

function downloadPlan(r: DesignResult) {
  const svgs = [document.getElementById("print-plan-0"), document.getElementById("print-plan-1")].filter(Boolean) as Element[];
  if (!svgs.length) return;
  const one = svgs[0].outerHTML;
  download(`ofie-plan.svg`, `<?xml version="1.0" encoding="UTF-8"?>\n${one}`, "image/svg+xml");
  if (svgs[1]) setTimeout(() => download(`ofie-plan-upper.svg`, `<?xml version="1.0" encoding="UTF-8"?>\n${svgs[1].outerHTML}`, "image/svg+xml"), 400);
  void r;
}
