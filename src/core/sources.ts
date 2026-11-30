// Climate data sources: request builders and response parsers.
//
// Primary: Open-Meteo Historical Weather API (ERA5 / ERA5-Land reanalysis).
//   https://open-meteo.com/en/docs/historical-weather-api
//   Data licence CC BY 4.0, free API for non-commercial use only.
//   Attribution: "Weather data by Open-Meteo.com".
// Fallback 1: NASA POWER hourly (MERRA-2 and CERES), public, no key.
//   https://power.larc.nasa.gov/docs/services/api/temporal/hourly/
// Fallback 2: PVGIS TMY (EU JRC), a ready-made typical year, no rainfall.
//   https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis_en
//
// Everything here is pure except `fetchClimate`, which takes a fetch function
// so it can be tested and so the server route controls caching and limits.

import { HOURS, type ClimateYear, type Hourly, snapCell, HOURLY_KEYS } from "./climate.ts";
import { buildTypicalYear, fillGaps, type RawRecord } from "./typical.ts";

export const RECORD_YEARS: [number, number] = [2015, 2024];

export const OPEN_METEO_VARS = [
  "temperature_2m",
  "relative_humidity_2m",
  "wind_speed_10m",
  "wind_direction_10m",
  "shortwave_radiation",
  "direct_normal_irradiance",
  "diffuse_radiation",
  "precipitation",
  "cloud_cover",
] as const;

/** Archive API base. Set OFIE_OPEN_METEO_URL to use a self-hosted Open-Meteo instance (open source). */
const OPEN_METEO_BASE =
  (typeof process !== "undefined" && process.env?.OFIE_OPEN_METEO_URL) || "https://archive-api.open-meteo.com/v1/archive";

export function openMeteoUrl(lat: number, lon: number, years = RECORD_YEARS) {
  const q = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    start_date: `${years[0]}-01-01`,
    end_date: `${years[1]}-12-31`,
    hourly: OPEN_METEO_VARS.join(","),
    wind_speed_unit: "ms",
    timezone: "GMT",
  });
  return `${OPEN_METEO_BASE}?${q}`;
}

/** A tiny request (one variable, one day) whose only purpose is the time zone name. */
export function openMeteoTzUrl(lat: number, lon: number) {
  const q = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    start_date: "2020-01-15",
    end_date: "2020-01-15",
    hourly: "temperature_2m",
    timezone: "auto",
  });
  return `${OPEN_METEO_BASE}?${q}`;
}

type OpenMeteoResponse = {
  latitude: number;
  longitude: number;
  elevation: number;
  timezone?: string;
  utc_offset_seconds?: number;
  hourly: Record<string, (number | null)[]> & { time: (string | number)[] };
};

export function parseOpenMeteo(j: OpenMeteoResponse): { rec: RawRecord; elevation: number } {
  const h = j.hourly;
  const t0 = h.time[0];
  // With timezone=GMT, times look like "2015-01-01T00:00" (UTC, no suffix).
  const start = typeof t0 === "number" ? t0 * 1000 : Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(t0) ? t0 : `${t0}Z`);
  const map: Record<keyof Hourly, string> = {
    T: "temperature_2m",
    RH: "relative_humidity_2m",
    ws: "wind_speed_10m",
    wd: "wind_direction_10m",
    ghi: "shortwave_radiation",
    dni: "direct_normal_irradiance",
    dhi: "diffuse_radiation",
    rain: "precipitation",
    cloud: "cloud_cover",
  };
  const hourly = {} as Hourly;
  for (const k of HOURLY_KEYS) hourly[k] = fillGaps(h[map[k]] ?? new Array(h.time.length).fill(0));
  return { rec: { start, hourly }, elevation: j.elevation };
}

/** NASA POWER hourly, one calendar year per request (keeps each response small). */
export function nasaPowerUrl(lat: number, lon: number, year: number) {
  const q = new URLSearchParams({
    parameters: "T2M,RH2M,WS10M,WD10M,ALLSKY_SFC_SW_DWN,ALLSKY_SFC_SW_DNI,ALLSKY_SFC_SW_DIFF,PRECTOTCORR,CLOUD_AMT",
    community: "RE",
    longitude: lon.toFixed(2),
    latitude: lat.toFixed(2),
    start: `${year}0101`,
    end: `${year}1231`,
    format: "JSON",
    "time-standard": "UTC",
  });
  return `https://power.larc.nasa.gov/api/temporal/hourly/point?${q}`;
}

type PowerResponse = {
  geometry?: { coordinates?: number[] };
  properties: { parameter: Record<string, Record<string, number>> };
};

export function parseNasaPower(parts: PowerResponse[]): { rec: RawRecord; elevation: number } {
  const keys: Record<keyof Hourly, string> = {
    T: "T2M",
    RH: "RH2M",
    ws: "WS10M",
    wd: "WD10M",
    ghi: "ALLSKY_SFC_SW_DWN",
    dni: "ALLSKY_SFC_SW_DNI",
    dhi: "ALLSKY_SFC_SW_DIFF",
    rain: "PRECTOTCORR",
    cloud: "CLOUD_AMT",
  };
  const hourly = {} as Hourly;
  for (const k of HOURLY_KEYS) hourly[k] = [];
  let start = NaN;
  for (const p of parts) {
    const T = p.properties.parameter[keys.T];
    const stamps = Object.keys(T).sort();
    if (Number.isNaN(start)) {
      const s = stamps[0];
      start = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10));
    }
    for (const k of HOURLY_KEYS) {
      const series = p.properties.parameter[keys[k]] ?? {};
      const vals = stamps.map((s) => {
        const v = series[s];
        return v === undefined || v <= -998 ? null : v;
      });
      hourly[k].push(...fillGaps(vals));
    }
  }
  const elevation = parts[0]?.geometry?.coordinates?.[2] ?? 0;
  return { rec: { start, hourly }, elevation };
}

export function pvgisUrl(lat: number, lon: number) {
  return `https://re.jrc.ec.europa.eu/api/v5_3/tmy?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&outputformat=json`;
}

type PvgisResponse = {
  inputs?: { location?: { elevation?: number } };
  outputs: { months_selected?: { month: number; year: number }[]; tmy_hourly: Record<string, number | string>[] };
};

/** PVGIS TMY is already a typical year. It has no rainfall or cloud cover. */
export function parsePvgis(j: PvgisResponse): { hourly: Hourly; picked: number[]; elevation: number } {
  const rows = j.outputs.tmy_hourly;
  const hourly: Hourly = { T: [], RH: [], ws: [], wd: [], ghi: [], dni: [], dhi: [], rain: [], cloud: [] };
  for (const r of rows) {
    hourly.T.push(Number(r["T2m"]));
    hourly.RH.push(Number(r["RH"]));
    hourly.ws.push(Number(r["WS10m"]));
    hourly.wd.push(Number(r["WD10m"]));
    hourly.ghi.push(Number(r["G(h)"]));
    hourly.dni.push(Number(r["Gb(n)"]));
    hourly.dhi.push(Number(r["Gd(h)"]));
    hourly.rain.push(0);
    hourly.cloud.push(50);
  }
  if (hourly.T.length !== HOURS) throw new Error(`PVGIS returned ${hourly.T.length} hours`);
  const picked = (j.outputs.months_selected ?? []).sort((a, b) => a.month - b.month).map((m) => m.year);
  return { hourly, picked, elevation: j.inputs?.location?.elevation ?? 0 };
}

/** Standard (winter-free) UTC offset in hours for an IANA zone, using Intl. */
export function standardOffset(tz: string, year = 2019): number | null {
  try {
    const off = (ms: number) => {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(new Date(ms));
      const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
      const m = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
      if (!m) return 0;
      return (m[1] === "-" ? -1 : 1) * (Number(m[2]) + Number(m[3] ?? 0) / 60);
    };
    return Math.min(off(Date.UTC(year, 0, 15)), off(Date.UTC(year, 6, 15)));
  } catch {
    return null;
  }
}

export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export const ATTRIBUTION = {
  "open-meteo": "Weather data by Open-Meteo.com (ERA5 reanalysis, Copernicus Climate Change Service), CC BY 4.0",
  "nasa-power": "Data from the NASA Langley Research Center POWER Project, funded through the NASA Earth Science Directorate",
  pvgis: "PVGIS typical meteorological year, European Commission Joint Research Centre",
  fixture: "Synthetic test data",
} as const;

/** Fetch a record, build the typical year, and return a ClimateYear.
 *  Tries Open-Meteo, then NASA POWER, then PVGIS. */
export async function fetchClimate(latIn: number, lonIn: number, fetcher: Fetcher, log: (s: string) => void = () => {}): Promise<ClimateYear> {
  const { lat, lon, cell } = snapCell(latIn, lonIn);
  let tz = "UTC";
  let utcOffset = Math.round(lon / 15);
  try {
    const r = await fetcher(openMeteoTzUrl(lat, lon));
    if (r.ok) {
      const j = (await r.json()) as OpenMeteoResponse;
      if (j.timezone) {
        tz = j.timezone;
        utcOffset = standardOffset(tz) ?? (j.utc_offset_seconds ?? 0) / 3600;
      }
    }
  } catch (e) {
    log(`time zone lookup failed: ${String(e)}`);
  }
  const base = { lat, lon, cell, tz, utcOffset, created: new Date().toISOString() };

  const errors: string[] = [];
  try {
    const r = await fetcher(openMeteoUrl(lat, lon));
    if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`);
    const { rec, elevation } = parseOpenMeteo((await r.json()) as OpenMeteoResponse);
    const ty = buildTypicalYear(rec);
    return { ...base, elevation, source: "open-meteo", attribution: ATTRIBUTION["open-meteo"], years: ty.years, picked: ty.picked, missing: [], hourly: ty.hourly, ranges: ty.ranges, rainDaily: ty.rainDaily };
  } catch (e) {
    errors.push(String(e));
    log(`Open-Meteo failed: ${String(e)}`);
  }

  try {
    const parts: PowerResponse[] = [];
    for (let y = RECORD_YEARS[0]; y <= RECORD_YEARS[1]; y++) {
      const r = await fetcher(nasaPowerUrl(lat, lon, y));
      if (!r.ok) throw new Error(`NASA POWER HTTP ${r.status}`);
      parts.push((await r.json()) as PowerResponse);
    }
    const { rec, elevation } = parseNasaPower(parts);
    const ty = buildTypicalYear(rec);
    return { ...base, elevation, source: "nasa-power", attribution: ATTRIBUTION["nasa-power"], years: ty.years, picked: ty.picked, missing: [], hourly: ty.hourly, ranges: ty.ranges, rainDaily: ty.rainDaily };
  } catch (e) {
    errors.push(String(e));
    log(`NASA POWER failed: ${String(e)}`);
  }

  try {
    const r = await fetcher(pvgisUrl(lat, lon));
    if (!r.ok) throw new Error(`PVGIS HTTP ${r.status}`);
    const p = parsePvgis((await r.json()) as PvgisResponse);
    const zeros = new Array(12).fill(0);
    return {
      ...base,
      elevation: p.elevation,
      source: "pvgis",
      attribution: ATTRIBUTION.pvgis,
      years: [2005, 2023],
      picked: p.picked,
      missing: ["rain", "cloud"],
      hourly: p.hourly,
      ranges: { tMeanP10: zeros, tMeanP90: zeros, rainP10: zeros, rainP90: zeros, rainMean: zeros },
      rainDaily: [],
    };
  } catch (e) {
    errors.push(String(e));
  }
  throw new Error(`No climate source worked: ${errors.join("; ")}`);
}
