// Climate data types, compact storage, and psychrometric helpers.
//
// A ClimateYear is one typical year (8,760 hours, no leap day) for one 0.1
// degree grid cell. Hour i starts at i hours after 1 January 00:00 UTC.
// Radiation values follow Open-Meteo's convention: the mean over the hour
// that ENDS at the timestamp, so solar geometry for hour i is taken at
// i - 0.5 h (see data-and-methods.md, section 1).

export const HOURS = 8760;
export const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const MONTH_START_DAY = MONTH_DAYS.reduce<number[]>((a, d, i) => (a.push(i ? a[i - 1] + MONTH_DAYS[i - 1] : 0), a), []);
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type Hourly = {
  /** Dry-bulb air temperature at 2 m, deg C. */
  T: number[];
  /** Relative humidity at 2 m, %. */
  RH: number[];
  /** Wind speed at 10 m, m/s. */
  ws: number[];
  /** Wind direction at 10 m, degrees the wind blows FROM. */
  wd: number[];
  /** Global horizontal irradiance, W/m2 (hour-ending mean). */
  ghi: number[];
  /** Direct normal irradiance, W/m2. */
  dni: number[];
  /** Diffuse horizontal irradiance, W/m2. */
  dhi: number[];
  /** Precipitation, mm in the hour. */
  rain: number[];
  /** Total cloud cover, %. */
  cloud: number[];
};

export type ClimateMeta = {
  lat: number;
  lon: number;
  /** Grid cell key, e.g. "5.6,-0.2". */
  cell: string;
  elevation: number;
  /** IANA time zone name, if known. */
  tz: string;
  /** Standard-time UTC offset in hours (no daylight saving). */
  utcOffset: number;
  /** Where the data came from, for the UI and docs. */
  source: "open-meteo" | "nasa-power" | "pvgis" | "fixture";
  attribution: string;
  /** First and last year of the record used to build the typical year. */
  years: [number, number];
  /** Calendar year chosen for each month by the typical-year method. */
  picked: number[];
  /** Variables that were not available from the source (filled with zeros). */
  missing: string[];
  created: string;
  name?: string;
};

export type ClimateRanges = {
  /** 10th and 90th percentile of monthly mean temperature across the record. */
  tMeanP10: number[];
  tMeanP90: number[];
  /** 10th and 90th percentile of monthly rainfall across the record, mm. */
  rainP10: number[];
  rainP90: number[];
  /** Long-term mean monthly rainfall, mm. */
  rainMean: number[];
};

export type ClimateYear = ClimateMeta & {
  hourly: Hourly;
  ranges: ClimateRanges;
  /** Daily rainfall for every day of the whole record (mm), for tank sizing. */
  rainDaily: number[];
};

/** Packed form stored on disk and sent over the network: integers only. */
export type PackedClimate = ClimateMeta & {
  v: 1;
  ranges: ClimateRanges;
  /** Scaled integers. T x10, RH x1, ws x10, wd x1, ghi/dni/dhi x1, rain x10, cloud x1. */
  h: Record<keyof Hourly, number[]>;
  rainDaily10: number[];
};

const SCALE: Record<keyof Hourly, number> = { T: 10, RH: 1, ws: 10, wd: 1, ghi: 1, dni: 1, dhi: 1, rain: 10, cloud: 1 };
export const HOURLY_KEYS = Object.keys(SCALE) as (keyof Hourly)[];

export function packClimate(c: ClimateYear): PackedClimate {
  const { hourly, rainDaily, ...meta } = c;
  const h = {} as PackedClimate["h"];
  for (const k of HOURLY_KEYS) h[k] = hourly[k].map((x) => Math.round(x * SCALE[k]));
  const r1 = (a: number[]) => a.map((x) => Math.round(x * 10) / 10);
  return {
    v: 1,
    ...meta,
    ranges: {
      tMeanP10: r1(c.ranges.tMeanP10),
      tMeanP90: r1(c.ranges.tMeanP90),
      rainP10: r1(c.ranges.rainP10),
      rainP90: r1(c.ranges.rainP90),
      rainMean: r1(c.ranges.rainMean),
    },
    h,
    rainDaily10: rainDaily.map((x) => Math.round(x * 10)),
  };
}

export function unpackClimate(p: PackedClimate): ClimateYear {
  const { h, rainDaily10, v: _v, ...meta } = p;
  const hourly = {} as Hourly;
  for (const k of HOURLY_KEYS) hourly[k] = h[k].map((x) => x / SCALE[k]);
  return { ...meta, hourly, rainDaily: rainDaily10.map((x) => x / 10) };
}

/** Snap a coordinate to the 0.1 degree cache grid. */
export function snapCell(lat: number, lon: number) {
  const s = (x: number) => Math.round(x * 10) / 10;
  const la = Math.max(-89.9, Math.min(89.9, s(lat)));
  let lo = s(lon);
  if (lo > 180) lo -= 360;
  if (lo < -180) lo += 360;
  const f = (x: number) => (Object.is(x, -0) ? 0 : x).toFixed(1);
  return { lat: la, lon: lo, cell: `${f(la)},${f(lo)}` };
}

/** Day of year (0-364) and month (0-11) for an hour index. */
export const dayOfHour = (i: number) => Math.floor(i / 24);
export function monthOfDay(d: number) {
  for (let m = 11; m >= 0; m--) if (d >= MONTH_START_DAY[m]) return m;
  return 0;
}
export const monthOfHour = (i: number) => monthOfDay(dayOfHour(i));

/** UTC milliseconds for an hour index in a reference non-leap year (2019). */
export const hourToUtcMs = (i: number) => Date.UTC(2019, 0, 1) + i * 3600000;

/** Local standard hour of day (0-23.99) for hour index i. */
export const localHourOf = (i: number, utcOffset: number) => (((i + utcOffset) % 24) + 24) % 24;

/* ---------------- psychrometrics ---------------- */

/** Saturation vapour pressure over water, hPa (Magnus form, Alduchov & Eskridge 1996). */
export const satVap = (T: number) => 6.1094 * Math.exp((17.625 * T) / (T + 243.04));

/** Dew point, deg C (Magnus form). */
export function dewPoint(T: number, RH: number) {
  const g = Math.log(Math.max(1, RH) / 100) + (17.625 * T) / (243.04 + T);
  return (243.04 * g) / (17.625 - g);
}

/** Standard atmospheric pressure at an elevation, kPa (ASHRAE Fundamentals 2017, ch. 1, eq. 3). */
export const pressureAt = (elev: number) => 101.325 * Math.pow(1 - 2.25577e-5 * elev, 5.2559);

/** Humidity ratio, g water per kg dry air. */
export function humidityRatio(T: number, RH: number, kPa = 101.325) {
  const pv = (satVap(T) / 10) * (RH / 100);
  return (622 * pv) / (kPa - pv);
}

/** Wet-bulb temperature, deg C, from Stull (2011), J. Appl. Meteor. Climatol. 50:2267. Valid 5-99 % RH, -20 to 50 C. */
export function wetBulb(T: number, RH: number) {
  return (
    T * Math.atan(0.151977 * Math.sqrt(RH + 8.313659)) +
    Math.atan(T + RH) -
    Math.atan(RH - 1.676331) +
    0.00391838 * Math.pow(RH, 1.5) * Math.atan(0.023101 * RH) -
    4.686035
  );
}

/** Relative humidity for a temperature, keeping the same vapour pressure as (T0, RH0). */
export function rhAt(T: number, T0: number, RH0: number) {
  return Math.min(100, (satVap(T0) * RH0) / satVap(T));
}

/* ---------------- small stats ---------------- */

export const mean = (a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
};

export function quantile(a: number[], q: number) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
